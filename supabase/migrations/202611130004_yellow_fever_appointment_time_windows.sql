begin;

create or replace function public.is_valid_vaccination_time_window(
  p_starts_at time,
  p_ends_at time
)
returns boolean
language sql
immutable
as $$
  select p_starts_at = any(array[
      time '10:00', time '10:30', time '11:00', time '11:30',
      time '12:00', time '12:30', time '14:00', time '14:30',
      time '15:00', time '15:30', time '16:00'
    ])
    and p_ends_at = p_starts_at + interval '30 minutes';
$$;
revoke all on function public.is_valid_vaccination_time_window(time, time) from public, anon, authenticated;
grant execute on function public.is_valid_vaccination_time_window(time, time) to anon, authenticated, service_role;

alter table public.vaccination_registrations
  drop constraint vaccination_registrations_terms_consent_consistent_check;
alter table public.vaccination_registrations
  add constraint vaccination_registrations_terms_consent_consistent_check check (
    (
      terms_accepted
      and (
        (accepted_terms_count = 29 and terms_version = 'yellow-fever-terms-v4')
        or (accepted_terms_count = 29 and terms_version = 'yellow-fever-terms-v3')
        or (accepted_terms_count = 31 and terms_version = 'yellow-fever-terms-v2')
        or (accepted_terms_count = 34 and terms_version = 'yellow-fever-terms-v1')
      )
      and consent_given
      and consent_timestamp is not null
    )
    or (
      not terms_accepted
      and accepted_terms_count = 0
      and not consent_given
      and terms_version is null
      and consent_timestamp is null
    )
  );

drop policy "Public can view open future vaccination sessions" on public.vaccination_sessions;
create policy "Public can view future vaccination time windows"
  on public.vaccination_sessions for select to anon, authenticated
  using (
    status in ('open', 'full', 'cancelled')
    and session_date >= (now() at time zone 'Asia/Kolkata')::date
    and public.is_valid_vaccination_time_window(starts_at, ends_at)
    and (
      extract(isodow from session_date)::integer in (1, 3, 5)
      or public.has_permission('registrations:read')
    )
  );

create or replace function public.update_vaccination_session_booked_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  old_is_booked boolean := false;
  new_is_booked boolean := false;
  old_session_date date;
  new_session_date date;
  daily_bookings integer;
begin
  if tg_op <> 'INSERT' then
    old_is_booked := old.status in ('pending', 'confirmed');
  end if;
  if tg_op <> 'DELETE' then
    new_is_booked := new.status in ('pending', 'confirmed');
  end if;

  if old_is_booked then
    select session_date into old_session_date
    from public.vaccination_sessions where id = old.session_id;
  end if;
  if new_is_booked then
    select session_date into new_session_date
    from public.vaccination_sessions where id = new.session_id;
    if not found then raise exception 'SESSION_UNAVAILABLE'; end if;
  end if;

  if old_is_booked and new_is_booked and old_session_date is distinct from new_session_date then
    if old_session_date < new_session_date then
      perform pg_advisory_xact_lock(hashtextextended(old_session_date::text, 2));
      perform pg_advisory_xact_lock(hashtextextended(new_session_date::text, 2));
    else
      perform pg_advisory_xact_lock(hashtextextended(new_session_date::text, 2));
      perform pg_advisory_xact_lock(hashtextextended(old_session_date::text, 2));
    end if;
  elsif new_is_booked then
    perform pg_advisory_xact_lock(hashtextextended(new_session_date::text, 2));
  elsif old_is_booked then
    perform pg_advisory_xact_lock(hashtextextended(old_session_date::text, 2));
  end if;

  if tg_op <> 'INSERT' and old_is_booked
    and (tg_op = 'DELETE' or not new_is_booked or old.session_id is distinct from new.session_id) then
    update public.vaccination_sessions
    set booked_count = greatest(0, booked_count - 1),
        status = case
          when status = 'cancelled' then 'cancelled'
          when greatest(0, booked_count - 1) >= capacity then 'full'
          else 'open'
        end,
        active = case when status = 'cancelled' then false else active end,
        updated_at = now()
    where id = old.session_id;
  end if;

  if tg_op <> 'DELETE' and new_is_booked
    and (tg_op = 'INSERT' or not old_is_booked or old.session_id is distinct from new.session_id) then
    if not exists (
      select 1
      from public.vaccination_sessions s
      where s.id = new.session_id
        and s.active
        and s.status = 'open'
        and s.capacity = 5
        and public.is_valid_vaccination_time_window(s.starts_at, s.ends_at)
        and s.session_date >= (now() at time zone 'Asia/Kolkata')::date
        and (s.session_date > (now() at time zone 'Asia/Kolkata')::date
          or (now() at time zone 'Asia/Kolkata')::time < s.starts_at)
        and extract(isodow from s.session_date)::integer in (1, 3, 5)
        and not exists (
          select 1 from public.government_holidays h where h.holiday_date = s.session_date
        )
    ) then
      raise exception 'SESSION_UNAVAILABLE';
    end if;

    select count(*)::integer into daily_bookings
    from public.appointments a
    join public.vaccination_sessions s on s.id = a.session_id
    where s.session_date = new_session_date
      and a.status in ('pending', 'confirmed');
    if daily_bookings > 40 then raise exception 'SESSION_DAY_FULL'; end if;

    update public.vaccination_sessions
    set booked_count = booked_count + 1,
        status = case when booked_count + 1 >= capacity then 'full' else status end,
        updated_at = now()
    where id = new.session_id
      and active
      and status = 'open'
      and capacity = 5
      and public.is_valid_vaccination_time_window(starts_at, ends_at)
      and booked_count < capacity;
    if not found then raise exception 'SESSION_FULL'; end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.ensure_vaccination_calendar_sessions(
  p_from_date date,
  p_to_date date
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  created_count integer;
begin
  if p_from_date is null or p_to_date is null or p_to_date < p_from_date
    or p_to_date - p_from_date > 370 then
    raise exception 'INVALID_CALENDAR_RANGE';
  end if;

  insert into public.vaccination_sessions(session_date, starts_at, ends_at, capacity, active, status)
  select d::date, slots.starts_at, (slots.starts_at + interval '30 minutes')::time, 5, true, 'open'
  from generate_series(p_from_date, p_to_date, interval '1 day') as dates(d)
  cross join unnest(array[
    time '10:00', time '10:30', time '11:00', time '11:30',
    time '12:00', time '12:30', time '14:00', time '14:30',
    time '15:00', time '15:30', time '16:00'
  ]) as slots(starts_at)
  where d::date >= (now() at time zone 'Asia/Kolkata')::date
    and extract(isodow from d)::integer in (1, 3, 5)
    and not exists (
      select 1 from public.government_holidays h where h.holiday_date = d::date
    )
  on conflict (session_date, starts_at) do nothing;
  get diagnostics created_count = row_count;
  return created_count;
end;
$$;

drop function public.list_vaccination_calendar(date, date);
create function public.list_vaccination_calendar(
  p_from_date date,
  p_to_date date
)
returns table(
  session_id uuid,
  session_date date,
  session_time time,
  total_capacity integer,
  booked_count integer,
  available_slots integer,
  session_status text,
  holiday_name text,
  holiday_type text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with slot_bookings as (
    select
      s.id,
      s.session_date,
      s.starts_at,
      s.ends_at,
      s.capacity,
      s.active,
      s.status,
      count(a.id) filter (where a.status in ('pending', 'confirmed'))::integer as booked_count
    from public.vaccination_sessions s
    left join public.appointments a on a.session_id = s.id
    where s.session_date between p_from_date and p_to_date
    group by s.id, s.session_date, s.starts_at, s.ends_at, s.capacity, s.active, s.status
  ),
  daily_counts as (
    select
      session_date,
      sum(booked_count)::integer as booked_count,
      count(*) filter (
        where public.is_valid_vaccination_time_window(starts_at, ends_at)
      )::integer as schedule_slots,
      count(*) filter (
        where public.is_valid_vaccination_time_window(starts_at, ends_at)
          and active and status <> 'cancelled'
      )::integer as enabled_slots,
      count(*) filter (
        where public.is_valid_vaccination_time_window(starts_at, ends_at)
          and active and status <> 'cancelled'
          and (session_date > (now() at time zone 'Asia/Kolkata')::date
            or (now() at time zone 'Asia/Kolkata')::time < starts_at)
      )::integer as future_enabled_slots,
      coalesce(sum(
        case when public.is_valid_vaccination_time_window(starts_at, ends_at)
          and active and status = 'open' and capacity = 5
          and (session_date > (now() at time zone 'Asia/Kolkata')::date
            or (now() at time zone 'Asia/Kolkata')::time < starts_at)
          then greatest(0, capacity - booked_count)
          else 0
        end
      ), 0)::integer as remaining_window_capacity
    from slot_bookings
    group by session_date
  )
  select
    null::uuid,
    d::date,
    null::time,
    40,
    coalesce(dc.booked_count, 0),
    least(greatest(0, 40 - coalesce(dc.booked_count, 0)), coalesce(dc.remaining_window_capacity, 0)),
    case
      when h.id is not null then 'holiday'
      when d::date < (now() at time zone 'Asia/Kolkata')::date then 'closed'
      when coalesce(dc.booked_count, 0) >= 40 then 'full'
      when least(greatest(0, 40 - coalesce(dc.booked_count, 0)), coalesce(dc.remaining_window_capacity, 0)) > 0 then 'open'
      when coalesce(dc.schedule_slots, 0) > 0 and coalesce(dc.enabled_slots, 0) = 0 then 'cancelled'
      when coalesce(dc.schedule_slots, 0) > 0 and coalesce(dc.future_enabled_slots, 0) = 0 then 'closed'
      when coalesce(dc.future_enabled_slots, 0) > 0 then 'full'
      else 'closed'
    end,
    h.holiday_name,
    h.holiday_type
  from generate_series(p_from_date, p_to_date, interval '1 day') dates(d)
  left join daily_counts dc on dc.session_date = d::date
  left join lateral (
    select holiday.id, holiday.holiday_name, holiday.holiday_type
    from public.government_holidays holiday
    where holiday.holiday_date = d::date
    order by case when holiday.holiday_type = 'general' then 0 else 1 end
    limit 1
  ) h on true
  where extract(isodow from d)::integer in (1, 3, 5) or h.id is not null
  order by d::date;
$$;
grant execute on function public.list_vaccination_calendar(date, date) to anon, authenticated, service_role;

create or replace function public.list_vaccination_time_slots(
  p_from_date date,
  p_to_date date
)
returns table(
  session_id uuid,
  session_date date,
  session_time time,
  ends_at time,
  total_capacity integer,
  booked_count integer,
  available_slots integer,
  session_status text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with slot_bookings as (
    select
      s.id,
      s.session_date,
      s.starts_at,
      s.ends_at,
      s.capacity,
      s.active,
      s.status,
      count(a.id) filter (where a.status in ('pending', 'confirmed'))::integer as booked_count
    from public.vaccination_sessions s
    left join public.appointments a on a.session_id = s.id
    where s.session_date between p_from_date and p_to_date
    group by s.id, s.session_date, s.starts_at, s.ends_at, s.capacity, s.active, s.status
  ),
  daily_counts as (
    select session_date, sum(booked_count)::integer as booked_count
    from slot_bookings
    group by session_date
  )
  select
    s.id,
    s.session_date,
    s.starts_at,
    s.ends_at,
    least(s.capacity, 5),
    s.booked_count,
    case
      when h.id is not null or not s.active or s.status = 'cancelled'
        or s.capacity <> 5
        or s.session_date < (now() at time zone 'Asia/Kolkata')::date
        or (s.session_date = (now() at time zone 'Asia/Kolkata')::date
          and (now() at time zone 'Asia/Kolkata')::time >= s.starts_at)
        or coalesce(dc.booked_count, 0) >= 40
        or s.booked_count >= least(s.capacity, 5)
        or s.status = 'full'
      then 0
      else least(
        greatest(0, 40 - coalesce(dc.booked_count, 0)),
        greatest(0, least(s.capacity, 5) - s.booked_count)
      )
    end,
    case
      when h.id is not null then 'holiday'
      when not s.active or s.status = 'cancelled' then 'cancelled'
      when not public.is_valid_vaccination_time_window(s.starts_at, s.ends_at) or s.capacity <> 5 then 'closed'
      when s.session_date < (now() at time zone 'Asia/Kolkata')::date then 'closed'
      when s.session_date = (now() at time zone 'Asia/Kolkata')::date
        and (now() at time zone 'Asia/Kolkata')::time >= s.starts_at then 'closed'
      when coalesce(dc.booked_count, 0) >= 40
        or s.booked_count >= least(s.capacity, 5) or s.status = 'full' then 'full'
      else 'open'
    end
  from slot_bookings s
  left join daily_counts dc on dc.session_date = s.session_date
  left join lateral (
    select holiday.id
    from public.government_holidays holiday
    where holiday.holiday_date = s.session_date
    limit 1
  ) h on true
  where public.is_valid_vaccination_time_window(s.starts_at, s.ends_at)
    and extract(isodow from s.session_date)::integer in (1, 3, 5)
  order by s.session_date, s.starts_at;
$$;
grant execute on function public.list_vaccination_time_slots(date, date) to service_role;
revoke all on function public.list_vaccination_time_slots(date, date) from public, anon, authenticated;

create or replace function public.list_available_vaccination_sessions(p_from_date date)
returns table(
  session_id uuid,
  session_date date,
  starts_at time,
  ends_at time,
  remaining_capacity integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select slots.session_id, slots.session_date, slots.session_time, slots.ends_at, slots.available_slots
  from public.list_vaccination_time_slots(
    p_from_date,
    p_from_date + 41
  ) slots
  where slots.session_status = 'open'
    and slots.available_slots > 0
    and coalesce((
      select (value ->> 'enabled')::boolean
      from public.site_settings
      where key = 'booking'
    ), false)
  order by slots.session_date, slots.session_time
  limit 120;
$$;

create or replace function public.create_vaccination_booking(
  p_full_name text,
  p_email text,
  p_phone text,
  p_identity_hash text,
  p_session_id uuid,
  p_booking_token_hash text,
  p_documents jsonb,
  p_terms_accepted boolean,
  p_accepted_terms_count integer,
  p_consent_given boolean,
  p_terms_version text,
  p_consent_timestamp timestamptz,
  p_aadhaar_ciphertext text,
  p_aadhaar_hash text,
  p_aadhaar_last4 text
)
returns table(
  registration_id uuid,
  appointment_id uuid,
  registration_number text,
  appointment_date date,
  session_time time
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_session public.vaccination_sessions%rowtype;
  new_registration_id uuid;
  new_appointment_id uuid;
  new_registration_number text;
  selected_session_date date;
  daily_bookings integer;
begin
  if p_terms_accepted is distinct from true
    or p_accepted_terms_count is distinct from 29
    or p_consent_given is distinct from true
    or p_terms_version is distinct from 'yellow-fever-terms-v4'
    or p_consent_timestamp is null
    or p_consent_timestamp > now()
    or p_consent_timestamp < now() - interval '4 hours' then
    raise exception 'TERMS_CONSENT_REQUIRED';
  end if;
  if p_aadhaar_ciphertext is null or length(p_aadhaar_ciphertext) < 40
    or p_aadhaar_hash is null or p_aadhaar_hash !~ '^[0-9a-f]{64}$'
    or p_aadhaar_last4 is null or p_aadhaar_last4 !~ '^[0-9]{4}$' then
    raise exception 'AADHAAR_REQUIRED';
  end if;

  if coalesce((
    select (value ->> 'enabled')::boolean
    from public.site_settings
    where key = 'booking'
  ), false) is not true then
    raise exception 'BOOKING_DISABLED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_identity_hash, 0));
  perform pg_advisory_xact_lock(hashtextextended(p_aadhaar_hash, 1));
  select session_date into selected_session_date
  from public.vaccination_sessions where id = p_session_id;
  if not found then raise exception 'SESSION_UNAVAILABLE'; end if;
  perform pg_advisory_xact_lock(hashtextextended(selected_session_date::text, 2));

  select * into target_session
  from public.vaccination_sessions
  where id = p_session_id
    and active
    and status = 'open'
    and capacity = 5
    and public.is_valid_vaccination_time_window(starts_at, ends_at)
    and session_date >= (now() at time zone 'Asia/Kolkata')::date
    and (session_date > (now() at time zone 'Asia/Kolkata')::date
      or (now() at time zone 'Asia/Kolkata')::time < starts_at)
    and extract(isodow from session_date)::integer in (1, 3, 5)
    and not exists (
      select 1 from public.government_holidays h where h.holiday_date = session_date
    )
  for update;
  if not found then
    if exists (
      select 1 from public.vaccination_sessions s
      where s.id = p_session_id and s.active and s.booked_count >= least(s.capacity, 5)
    ) then
      raise exception 'SESSION_FULL';
    end if;
    raise exception 'SESSION_UNAVAILABLE';
  end if;

  select count(*)::integer into daily_bookings
  from public.appointments a
  join public.vaccination_sessions s on s.id = a.session_id
  where s.session_date = target_session.session_date
    and a.status in ('pending', 'confirmed');
  if daily_bookings >= 40 then raise exception 'SESSION_DAY_FULL'; end if;
  if target_session.booked_count >= target_session.capacity then raise exception 'SESSION_FULL'; end if;

  if exists (
    select 1 from public.vaccination_registrations
    where (identity_hash = p_identity_hash or aadhaar_hash = p_aadhaar_hash)
      and status in ('pending', 'confirmed')
  ) then
    raise exception 'DUPLICATE_BOOKING';
  end if;

  begin
    insert into public.vaccination_registrations (
      booking_token_hash, identity_hash, full_name, email, phone,
      consent_privacy_at, consent_booking_terms_at,
      terms_accepted, accepted_terms_count, consent_given, terms_version, consent_timestamp,
      aadhaar_ciphertext, aadhaar_hash, aadhaar_last4
    )
    values (
      p_booking_token_hash, p_identity_hash, p_full_name, nullif(p_email, ''),
      p_phone, now(), now(), true, 29, true, p_terms_version, p_consent_timestamp,
      p_aadhaar_ciphertext, p_aadhaar_hash, p_aadhaar_last4
    )
    returning id into new_registration_id;
  exception when unique_violation then
    raise exception 'DUPLICATE_BOOKING';
  end;

  new_registration_number := 'YF-' ||
    to_char((now() at time zone 'Asia/Kolkata'), 'YYYY') || '-' ||
    upper(replace(new_registration_id::text, '-', ''));
  insert into public.appointments(registration_id, session_id, status, registration_number)
  values (new_registration_id, p_session_id, 'confirmed', new_registration_number)
  returning id into new_appointment_id;

  insert into public.uploaded_documents (
    registration_id, object_path, original_filename, mime_type, file_size, category
  )
  select
    new_registration_id,
    item ->> 'path',
    item ->> 'name',
    item ->> 'type',
    (item ->> 'size')::integer,
    coalesce(item ->> 'category', 'supporting')
  from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb)) as item;

  insert into public.audit_logs(action, entity_type, entity_id, after_data)
  values (
    'booking.created',
    'vaccination_registration',
    new_registration_id::text,
    jsonb_build_object(
      'appointment_id', new_appointment_id,
      'registration_number', new_registration_number,
      'appointment_date', target_session.session_date,
      'session_time', target_session.starts_at,
      'status', 'confirmed',
      'terms_version', p_terms_version,
      'accepted_terms_count', 29,
      'consent_given', true
    )
  );

  return query select new_registration_id, new_appointment_id, new_registration_number,
    target_session.session_date, target_session.starts_at;
end;
$$;
grant execute on function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb, boolean, integer, boolean, text, timestamptz, text, text, text) to service_role;
revoke all on function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb, boolean, integer, boolean, text, timestamptz, text, text, text) from public, anon, authenticated;

create or replace function public.manage_vaccination_booking(
  p_booking_token_hash text,
  p_action text,
  p_new_session_id uuid default null,
  p_reason text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_appointment public.appointments%rowtype;
  new_session public.vaccination_sessions%rowtype;
  old_session_date date;
  new_session_date date;
  daily_bookings integer;
  slot_bookings integer;
begin
  select a.* into current_appointment
  from public.appointments a
  join public.vaccination_registrations r on r.id = a.registration_id
  where r.booking_token_hash = p_booking_token_hash and r.status = 'confirmed'
  for update of a;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;

  select session_date into old_session_date
  from public.vaccination_sessions where id = current_appointment.session_id;
  if not found then raise exception 'SESSION_UNAVAILABLE'; end if;

  if p_action = 'cancel' then
    perform pg_advisory_xact_lock(hashtextextended(old_session_date::text, 2));
    perform 1 from public.vaccination_sessions where id = current_appointment.session_id for update;
    update public.appointments set status = 'cancelled', updated_at = now()
      where id = current_appointment.id;
    update public.vaccination_registrations
      set status = 'cancelled', updated_at = now(), version = version + 1
      where id = current_appointment.registration_id;
    insert into public.audit_logs(action, entity_type, entity_id, after_data)
      values ('booking.cancelled_by_holder', 'vaccination_registration',
        current_appointment.registration_id::text,
        jsonb_build_object('reason', left(coalesce(p_reason, ''), 500)));
    return true;
  end if;

  if p_action <> 'reschedule' or p_new_session_id is null then
    raise exception 'INVALID_BOOKING_ACTION';
  end if;
  if p_new_session_id = current_appointment.session_id then return true; end if;

  select session_date into new_session_date
  from public.vaccination_sessions where id = p_new_session_id;
  if not found then raise exception 'SESSION_UNAVAILABLE'; end if;

  if old_session_date < new_session_date then
    perform pg_advisory_xact_lock(hashtextextended(old_session_date::text, 2));
    perform pg_advisory_xact_lock(hashtextextended(new_session_date::text, 2));
  elsif old_session_date > new_session_date then
    perform pg_advisory_xact_lock(hashtextextended(new_session_date::text, 2));
    perform pg_advisory_xact_lock(hashtextextended(old_session_date::text, 2));
  else
    perform pg_advisory_xact_lock(hashtextextended(new_session_date::text, 2));
  end if;

  perform 1 from public.vaccination_sessions
  where id in (current_appointment.session_id, p_new_session_id)
  order by id for update;
  select * into new_session
  from public.vaccination_sessions
  where id = p_new_session_id
    and active and status = 'open' and capacity = 5
    and public.is_valid_vaccination_time_window(starts_at, ends_at)
    and session_date >= (now() at time zone 'Asia/Kolkata')::date
    and (session_date > (now() at time zone 'Asia/Kolkata')::date
      or (now() at time zone 'Asia/Kolkata')::time < starts_at)
    and extract(isodow from session_date)::integer in (1, 3, 5)
    and not exists (
      select 1 from public.government_holidays h where h.holiday_date = session_date
    )
  for update;
  if not found then raise exception 'SESSION_UNAVAILABLE'; end if;

  select count(*)::integer into slot_bookings
  from public.appointments
  where session_id = p_new_session_id
    and status in ('pending', 'confirmed')
    and id <> current_appointment.id;
  if slot_bookings >= new_session.capacity then raise exception 'SESSION_FULL'; end if;

  select count(*)::integer into daily_bookings
  from public.appointments a
  join public.vaccination_sessions s on s.id = a.session_id
  where s.session_date = new_session.session_date
    and a.status in ('pending', 'confirmed')
    and a.id <> current_appointment.id;
  if daily_bookings >= 40 then raise exception 'SESSION_DAY_FULL'; end if;

  update public.appointments
  set session_id = p_new_session_id, updated_at = now()
  where id = current_appointment.id;
  update public.vaccination_registrations
  set updated_at = now(), version = version + 1
  where id = current_appointment.registration_id;
  insert into public.audit_logs(action, entity_type, entity_id, before_data, after_data)
    values ('booking.rescheduled_by_holder', 'vaccination_registration',
      current_appointment.registration_id::text,
      jsonb_build_object('session_id', current_appointment.session_id),
      jsonb_build_object('session_id', p_new_session_id, 'reason', left(coalesce(p_reason, ''), 500)));
  return true;
end;
$$;

create or replace function public.admin_save_vaccination_session(
  p_session_id uuid,
  p_session_date date,
  p_starts_at time,
  p_ends_at time,
  p_capacity integer,
  p_active boolean
)
returns table(id uuid, session_date date, starts_at time, ends_at time, capacity integer, active boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  selected_id uuid;
  existing_session public.vaccination_sessions%rowtype;
begin
  if not public.has_permission('registrations:write') then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if p_session_date < (now() at time zone 'Asia/Kolkata')::date
    or (p_session_date = (now() at time zone 'Asia/Kolkata')::date
      and p_active
      and (now() at time zone 'Asia/Kolkata')::time >= p_starts_at)
    or extract(isodow from p_session_date)::integer not in (1, 3, 5)
    or not public.is_valid_vaccination_time_window(p_starts_at, p_ends_at)
    or p_capacity is distinct from 5
    or exists (select 1 from public.government_holidays h where h.holiday_date = p_session_date) then
    raise exception 'INVALID_SESSION';
  end if;

  if p_session_id is not null then
    select * into existing_session from public.vaccination_sessions
    where vaccination_sessions.id = p_session_id;
    if not found then raise exception 'SESSION_NOT_FOUND'; end if;
    if existing_session.session_date is distinct from p_session_date
      or existing_session.starts_at is distinct from p_starts_at
      or existing_session.ends_at is distinct from p_ends_at
      or existing_session.capacity is distinct from 5 then
      raise exception 'SESSION_HAS_BOOKINGS';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_session_date::text, 2));
  if p_session_id is not null then
    select * into existing_session from public.vaccination_sessions
    where vaccination_sessions.id = p_session_id for update;
    if not found then raise exception 'SESSION_NOT_FOUND'; end if;
    if existing_session.booked_count > 5 then raise exception 'CAPACITY_BELOW_BOOKINGS'; end if;
    update public.vaccination_sessions
    set active = p_active,
      status = case when not p_active then 'cancelled'
        when booked_count >= 5 then 'full' else 'open' end,
      updated_at = now()
    where vaccination_sessions.id = p_session_id
    returning vaccination_sessions.id into selected_id;
  else
    insert into public.vaccination_sessions(session_date, starts_at, ends_at, capacity, active, status, created_by)
    values (p_session_date, p_starts_at, p_ends_at, 5, p_active,
      case when p_active then 'open' else 'cancelled' end, auth.uid())
    on conflict (session_date, starts_at) do update
      set active = excluded.active,
        status = case when not excluded.active then 'cancelled'
          when vaccination_sessions.booked_count >= 5 then 'full' else 'open' end,
        updated_at = now()
    returning vaccination_sessions.id into selected_id;
  end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
  values (
    auth.uid(),
    case when p_session_id is null then 'vaccination_session.created' else 'vaccination_session.updated' end,
    'vaccination_session',
    selected_id::text,
    jsonb_build_object(
      'session_date', p_session_date,
      'starts_at', p_starts_at,
      'ends_at', p_ends_at,
      'capacity', 5,
      'active', p_active
    )
  );
  return query select s.id, s.session_date, s.starts_at, s.ends_at, s.capacity, s.active
    from public.vaccination_sessions s where s.id = selected_id;
end;
$$;

grant execute on function public.ensure_vaccination_calendar_sessions(date, date) to service_role;
revoke all on function public.ensure_vaccination_calendar_sessions(date, date) from public, anon, authenticated;
grant execute on function public.list_vaccination_time_slots(date, date) to anon, authenticated, service_role;
grant execute on function public.list_available_vaccination_sessions(date) to anon, authenticated;
grant execute on function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb, boolean, integer, boolean, text, timestamptz, text, text, text) to service_role;
revoke all on function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb, boolean, integer, boolean, text, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.manage_vaccination_booking(text, text, uuid, text) to service_role;
revoke all on function public.manage_vaccination_booking(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_save_vaccination_session(uuid, date, time, time, integer, boolean) to authenticated;
revoke all on function public.admin_save_vaccination_session(uuid, date, time, time, integer, boolean) from public, anon;

commit;

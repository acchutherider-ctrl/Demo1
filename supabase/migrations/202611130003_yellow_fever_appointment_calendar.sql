alter table public.vaccination_registrations
  add column aadhaar_ciphertext text,
  add column aadhaar_hash text,
  add column aadhaar_last4 text;

alter table public.vaccination_registrations
  add constraint vaccination_registrations_aadhaar_fields_check check (
    (aadhaar_ciphertext is null and aadhaar_hash is null and aadhaar_last4 is null)
    or (
      aadhaar_ciphertext is not null
      and aadhaar_hash is not null
      and aadhaar_last4 is not null
      and aadhaar_hash ~ '^[0-9a-f]{64}$'
      and aadhaar_last4 ~ '^[0-9]{4}$'
    )
  ) not valid;

create table public.government_holidays (
  id uuid primary key default gen_random_uuid(),
  holiday_date date not null,
  holiday_name text not null check (length(trim(holiday_name)) between 2 and 200),
  holiday_type text not null check (holiday_type in ('general', 'local_closure')),
  calendar_year integer not null check (calendar_year between 2000 and 9999),
  source_notification text not null check (length(trim(source_notification)) between 2 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint government_holidays_year_matches_date check (calendar_year = extract(year from holiday_date)::integer),
  unique (holiday_date, holiday_type)
);
create index government_holidays_calendar_idx
  on public.government_holidays(calendar_year, holiday_date);
alter table public.government_holidays enable row level security;
grant select on public.government_holidays to anon, authenticated, service_role;
create policy "Public can view vaccination closure dates"
  on public.government_holidays for select to anon, authenticated using (true);
revoke insert, update, delete on public.government_holidays from anon, authenticated;

alter table public.vaccination_sessions
  add column booked_count integer not null default 0 check (booked_count >= 0),
  add column status text not null default 'open' check (status in ('open', 'full', 'cancelled')),
  add column session_time time generated always as (starts_at) stored,
  add column total_capacity integer generated always as (capacity) stored;
alter table public.vaccination_sessions
  add constraint vaccination_sessions_calendar_capacity_check check (capacity <= 40) not valid;
alter table public.appointments
  add column registration_number text;
alter table public.uploaded_documents
  add column category text not null default 'supporting'
    check (category in ('supporting', 'address_proof', 'aadhaar'));

update public.vaccination_sessions s
set booked_count = (
  select count(*)::integer
  from public.appointments a
  where a.session_id = s.id and a.status in ('pending', 'confirmed')
),
status = case
  when not s.active then 'cancelled'
  when (
    select count(*)::integer
    from public.appointments a
    where a.session_id = s.id and a.status in ('pending', 'confirmed')
  ) >= s.capacity then 'full'
  else 'open'
end;

update public.appointments a
set registration_number = 'YF-' ||
  to_char((a.created_at at time zone 'Asia/Kolkata'), 'YYYY') || '-' ||
  upper(replace(a.id::text, '-', ''))
where registration_number is null;
alter table public.appointments
  alter column registration_number set not null;
create unique index appointments_registration_number_uidx
  on public.appointments(registration_number);
create unique index vaccination_registrations_active_aadhaar_uidx
  on public.vaccination_registrations(aadhaar_hash)
  where status in ('pending', 'confirmed') and aadhaar_hash is not null;

create or replace function public.update_vaccination_session_booked_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  old_is_booked boolean := false;
  new_is_booked boolean := false;
  target_id uuid;
begin
  if tg_op <> 'INSERT' then
    old_is_booked := old.status in ('pending', 'confirmed');
  end if;
  if tg_op <> 'DELETE' then
    new_is_booked := new.status in ('pending', 'confirmed');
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
        and s.starts_at = time '09:30'
        and s.capacity <= 40
        and s.session_date >= (now() at time zone 'Asia/Kolkata')::date
        and (s.session_date > (now() at time zone 'Asia/Kolkata')::date
          or (now() at time zone 'Asia/Kolkata')::time < time '09:30')
        and extract(isodow from s.session_date)::integer in (1, 3, 5)
        and not exists (
          select 1 from public.government_holidays h where h.holiday_date = s.session_date
        )
    ) then
      raise exception 'SESSION_UNAVAILABLE';
    end if;
    update public.vaccination_sessions
    set booked_count = booked_count + 1,
        status = case when booked_count + 1 >= capacity then 'full' else status end,
        updated_at = now()
    where id = new.session_id
      and active
      and status = 'open'
      and starts_at = time '09:30'
      and capacity <= 40
      and booked_count < capacity;
    if not found then
      raise exception 'SESSION_FULL';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger appointments_update_session_booked_count
after insert or update of status, session_id or delete on public.appointments
for each row execute function public.update_vaccination_session_booked_count();

drop policy "Public can view available future sessions" on public.vaccination_sessions;
create policy "Public can view open future vaccination sessions"
  on public.vaccination_sessions for select to anon, authenticated
  using (
    status in ('open', 'full', 'cancelled')
    and session_date >= (now() at time zone 'Asia/Kolkata')::date
    and (extract(isodow from session_date)::integer in (1, 3, 5) or public.has_permission('registrations:read'))
  );

drop function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb, boolean, integer, boolean, text, timestamptz);
create function public.create_vaccination_booking(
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
begin
  if p_terms_accepted is distinct from true
    or p_accepted_terms_count is distinct from 29
    or p_consent_given is distinct from true
    or p_terms_version is distinct from 'yellow-fever-terms-v3'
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
    and starts_at = time '09:30'
    and session_date >= (now() at time zone 'Asia/Kolkata')::date
    and extract(isodow from session_date)::integer in (1, 3, 5)
    and not exists (
      select 1 from public.government_holidays h where h.holiday_date = session_date
    )
  for update;
  if not found then
    if exists (
      select 1 from public.vaccination_sessions s
      where s.id = p_session_id and s.active
        and s.capacity <= 40 and s.booked_count >= least(s.capacity, 40)
    ) then
      raise exception 'SESSION_FULL';
    end if;
    raise exception 'SESSION_UNAVAILABLE';
  end if;

  if target_session.capacity > 40 or target_session.booked_count >= 40
    or target_session.booked_count >= target_session.capacity then
    raise exception 'SESSION_FULL';
  end if;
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
  select d::date, time '09:30', time '12:00', 40, true, 'open'
  from generate_series(p_from_date, p_to_date, interval '1 day') as dates(d)
  where d::date >= (now() at time zone 'Asia/Kolkata')::date
    and (d::date > (now() at time zone 'Asia/Kolkata')::date
      or (now() at time zone 'Asia/Kolkata')::time < time '09:30')
    and extract(isodow from d)::integer in (1, 3, 5)
    and not exists (
      select 1 from public.government_holidays h where h.holiday_date = d::date
    )
    and not exists (
      select 1 from public.vaccination_sessions existing
      where existing.session_date = d::date
        and existing.starts_at < time '12:00'
        and existing.ends_at > time '09:30'
    )
  on conflict (session_date, starts_at) do nothing;
  get diagnostics created_count = row_count;
  return created_count;
end;
$$;

create or replace function public.list_vaccination_calendar(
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
  select
    s.id,
    d::date,
    time '09:30',
    least(coalesce(s.capacity, 40), 40),
    coalesce(s.booked_count, 0),
    greatest(0, least(coalesce(s.capacity, 40), 40) - coalesce(s.booked_count, 0)),
    case
      when h.id is not null then 'holiday'
      when s.id is null then 'closed'
      when s.status = 'cancelled' or not s.active then 'cancelled'
      when s.capacity > 40 then 'closed'
      when d::date < (now() at time zone 'Asia/Kolkata')::date then 'closed'
      when d::date = (now() at time zone 'Asia/Kolkata')::date
        and (now() at time zone 'Asia/Kolkata')::time >= time '09:30' then 'closed'
      when s.booked_count >= least(s.capacity, 40) then 'full'
      else 'open'
    end,
    h.holiday_name,
    h.holiday_type
  from generate_series(p_from_date, p_to_date, interval '1 day') dates(d)
  left join public.vaccination_sessions s
    on s.session_date = d::date and s.starts_at = time '09:30'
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
grant execute on function public.ensure_vaccination_calendar_sessions(date, date) to service_role;
revoke all on function public.ensure_vaccination_calendar_sessions(date, date) from public, anon, authenticated;
grant execute on function public.list_vaccination_calendar(date, date) to anon, authenticated, service_role;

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
      and (now() at time zone 'Asia/Kolkata')::time >= time '09:30')
    or extract(isodow from p_session_date)::integer not in (1, 3, 5)
    or p_starts_at is distinct from time '09:30'
    or p_ends_at <= p_starts_at
    or p_capacity is distinct from 40
    or exists (select 1 from public.government_holidays h where h.holiday_date = p_session_date) then
    raise exception 'INVALID_SESSION';
  end if;
  if exists (
    select 1 from public.vaccination_sessions other_session
    where other_session.session_date = p_session_date
      and other_session.id is distinct from p_session_id
      and not (p_session_id is null and other_session.starts_at = p_starts_at)
      and other_session.starts_at < p_ends_at
      and other_session.ends_at > p_starts_at
  ) then
    raise exception 'SESSION_OVERLAP';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_session_date::text, 2));
  if p_session_id is not null then
    select * into existing_session from public.vaccination_sessions
      where vaccination_sessions.id = p_session_id for update;
    if not found then raise exception 'SESSION_NOT_FOUND'; end if;
    if existing_session.booked_count > 0 and (
      existing_session.session_date is distinct from p_session_date
      or existing_session.starts_at is distinct from p_starts_at
      or existing_session.ends_at is distinct from p_ends_at
    ) then
      raise exception 'SESSION_HAS_BOOKINGS';
    end if;
    update public.vaccination_sessions
    set session_date = p_session_date,
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      capacity = 40,
      active = p_active,
      status = case when not p_active then 'cancelled'
        when booked_count >= 40 then 'full' else 'open' end,
      updated_at = now()
    where vaccination_sessions.id = p_session_id
    returning vaccination_sessions.id into selected_id;
  else
    insert into public.vaccination_sessions(session_date, starts_at, ends_at, capacity, active, status, created_by)
    values (p_session_date, p_starts_at, p_ends_at, 40, p_active,
      case when p_active then 'open' else 'cancelled' end, auth.uid())
    on conflict (session_date, starts_at) do update
      set active = excluded.active,
        status = case when not excluded.active then 'cancelled'
          when vaccination_sessions.booked_count >= 40 then 'full' else 'open' end,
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
      'capacity', 40,
      'active', p_active
    )
  );
  return query select s.id, s.session_date, s.starts_at, s.ends_at, s.capacity, s.active
    from public.vaccination_sessions s where s.id = selected_id;
end;
$$;

create or replace function public.admin_upsert_government_holiday(
  p_holiday_id uuid,
  p_holiday_date date,
  p_holiday_name text,
  p_holiday_type text,
  p_source_notification text
)
returns table(id uuid, holiday_date date, holiday_name text, holiday_type text, calendar_year integer, source_notification text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved_id uuid;
  existing_holiday_date date;
begin
  if not public.has_permission('registrations:write') then raise exception 'NOT_AUTHORIZED'; end if;
  if p_holiday_date is null
    or p_holiday_name is null or length(trim(p_holiday_name)) not between 2 and 200
    or p_holiday_type is null or p_holiday_type not in ('general', 'local_closure')
    or p_source_notification is null or length(trim(p_source_notification)) not between 2 and 500 then
    raise exception 'INVALID_HOLIDAY';
  end if;
  if p_holiday_id is null then
    perform pg_advisory_xact_lock(hashtextextended(p_holiday_date::text, 2));
    insert into public.government_holidays(holiday_date, holiday_name, holiday_type, calendar_year, source_notification)
    values (p_holiday_date, trim(p_holiday_name), p_holiday_type,
      extract(year from p_holiday_date)::integer, trim(p_source_notification))
    on conflict (holiday_date, holiday_type) do update set
      holiday_name = excluded.holiday_name,
      source_notification = excluded.source_notification,
      updated_at = now()
    returning government_holidays.id into saved_id;
  else
    select holiday_date into existing_holiday_date from public.government_holidays
      where government_holidays.id = p_holiday_id for update;
    if not found then raise exception 'HOLIDAY_NOT_FOUND'; end if;
    perform pg_advisory_xact_lock(hashtextextended(holiday_dates.holiday_date::text, 2))
    from (
      select p_holiday_date as holiday_date
      union
      select existing_holiday_date
    ) holiday_dates
    order by holiday_dates.holiday_date;
    update public.government_holidays
    set holiday_date = p_holiday_date,
      holiday_name = trim(p_holiday_name),
      holiday_type = p_holiday_type,
      calendar_year = extract(year from p_holiday_date)::integer,
      source_notification = trim(p_source_notification),
      updated_at = now()
    where government_holidays.id = p_holiday_id
    returning government_holidays.id into saved_id;
    if not found then raise exception 'HOLIDAY_NOT_FOUND'; end if;
  end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'government_holiday.saved', 'government_holiday', saved_id::text,
    jsonb_build_object('holiday_date', p_holiday_date, 'holiday_name', trim(p_holiday_name),
      'holiday_type', p_holiday_type, 'source_notification', trim(p_source_notification)));
  return query select h.id, h.holiday_date, h.holiday_name, h.holiday_type, h.calendar_year, h.source_notification
    from public.government_holidays h where h.id = saved_id;
end;
$$;

create or replace function public.admin_import_government_holidays(
  p_calendar_year integer,
  p_source_notification text,
  p_holidays jsonb
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  imported_count integer;
begin
  if not public.has_permission('registrations:write') then raise exception 'NOT_AUTHORIZED'; end if;
  if p_calendar_year not between 2000 and 9999
    or p_source_notification is null or length(trim(p_source_notification)) not between 2 and 500
    or jsonb_typeof(p_holidays) is distinct from 'array'
    or jsonb_array_length(p_holidays) not between 1 and 500 then
    raise exception 'INVALID_HOLIDAY_IMPORT';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_holidays) item
    where (item ->> 'holiday_date') is null
      or (item ->> 'holiday_date')::date is null
      or extract(year from (item ->> 'holiday_date')::date)::integer <> p_calendar_year
      or length(trim(coalesce(item ->> 'holiday_name', ''))) not between 2 and 200
  ) then
    raise exception 'INVALID_HOLIDAY_IMPORT';
  end if;
  if exists (
    select (item ->> 'holiday_date')::date
    from jsonb_array_elements(p_holidays) item
    group by (item ->> 'holiday_date')::date
    having count(*) > 1
  ) then
    raise exception 'INVALID_HOLIDAY_IMPORT';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(import_dates.holiday_date::text, 2))
  from (
    select distinct (item ->> 'holiday_date')::date as holiday_date
    from jsonb_array_elements(p_holidays) item
  ) import_dates
  order by import_dates.holiday_date;
  insert into public.government_holidays(holiday_date, holiday_name, holiday_type, calendar_year, source_notification)
  select distinct
    (item ->> 'holiday_date')::date,
    trim(item ->> 'holiday_name'),
    'general',
    p_calendar_year,
    trim(p_source_notification)
  from jsonb_array_elements(p_holidays) item
  on conflict (holiday_date, holiday_type) do update set
    holiday_name = excluded.holiday_name,
    source_notification = excluded.source_notification,
    updated_at = now();
  get diagnostics imported_count = row_count;
  insert into public.audit_logs(actor_id, action, entity_type, after_data)
  values (auth.uid(), 'government_holidays.imported', 'government_holiday',
    jsonb_build_object('calendar_year', p_calendar_year, 'source_notification', trim(p_source_notification),
      'holiday_count', imported_count));
  return imported_count;
end;
$$;

create or replace function public.admin_delete_government_holiday(p_holiday_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  removed public.government_holidays%rowtype;
begin
  if not public.has_permission('registrations:write') then raise exception 'NOT_AUTHORIZED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(h.holiday_date::text, 2))
  from public.government_holidays h where h.id = p_holiday_id;
  delete from public.government_holidays where id = p_holiday_id returning * into removed;
  if not found then raise exception 'HOLIDAY_NOT_FOUND'; end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data)
  values (auth.uid(), 'government_holiday.deleted', 'government_holiday', removed.id::text,
    jsonb_build_object('holiday_date', removed.holiday_date, 'holiday_name', removed.holiday_name,
      'holiday_type', removed.holiday_type, 'source_notification', removed.source_notification));
  return true;
end;
$$;

create or replace function public.admin_vaccination_month_report(
  p_from_date date,
  p_to_date date
)
returns table(
  registration_number text,
  patient_name text,
  mobile_number text,
  email text,
  appointment_date date,
  session_time time,
  appointment_status text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_permission('registrations:read') then raise exception 'NOT_AUTHORIZED'; end if;
  return query
  select a.registration_number, r.full_name, r.phone, r.email,
    s.session_date, s.starts_at, a.status
  from public.appointments a
  join public.vaccination_registrations r on r.id = a.registration_id
  join public.vaccination_sessions s on s.id = a.session_id
  where s.session_date between p_from_date and p_to_date
  order by s.session_date, s.starts_at, a.registration_number;
end;
$$;

grant execute on function public.admin_save_vaccination_session(uuid, date, time, time, integer, boolean) to authenticated;
grant execute on function public.admin_upsert_government_holiday(uuid, date, text, text, text) to authenticated;
grant execute on function public.admin_import_government_holidays(integer, text, jsonb) to authenticated;
grant execute on function public.admin_delete_government_holiday(uuid) to authenticated;
grant execute on function public.admin_vaccination_month_report(date, date) to authenticated;
revoke all on function public.admin_save_vaccination_session(uuid, date, time, time, integer, boolean) from public, anon;
revoke all on function public.admin_upsert_government_holiday(uuid, date, text, text, text) from public, anon;
revoke all on function public.admin_import_government_holidays(integer, text, jsonb) from public, anon;
revoke all on function public.admin_delete_government_holiday(uuid) from public, anon;
revoke all on function public.admin_vaccination_month_report(date, date) from public, anon;

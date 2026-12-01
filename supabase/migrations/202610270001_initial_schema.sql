create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  permissions jsonb not null default '{}'::jsonb,
  is_super_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  role_id uuid references public.roles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.has_permission(required_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    join public.roles r on r.id = p.role_id
    where p.id = auth.uid()
      and (
        r.is_super_admin
        or coalesce((r.permissions ->> required_permission)::boolean, false)
      )
  );
$$;

create table public.hospital_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  body jsonb not null default '{}'::jsonb,
  published boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  published boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.visitor_events (
  id uuid primary key default gen_random_uuid(),
  event_at timestamptz not null default now(),
  path text not null check (path like '/%'),
  visitor_digest text not null,
  approximate_country text,
  approximate_state text,
  approximate_city text,
  device_category text not null check (device_category in ('mobile', 'tablet', 'desktop', 'unknown')),
  browser_name text not null default 'unknown',
  referral_source text,
  user_agent_summary text,
  metadata_override jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index visitor_events_event_at_idx on public.visitor_events(event_at desc);
create index visitor_events_path_event_at_idx on public.visitor_events(path, event_at desc);

create table public.daily_analytics (
  event_day date not null,
  path text not null,
  device_category text not null,
  approximate_country text not null default '',
  event_count bigint not null default 0,
  unique_visitors bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (event_day, path, device_category, approximate_country)
);

create table public.visitor_daily_uniques (
  event_day date not null,
  path text not null,
  device_category text not null,
  approximate_country text not null default '',
  visitor_digest text not null,
  primary key (event_day, path, device_category, approximate_country, visitor_digest)
);

create or replace function public.aggregate_visitor_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  unique_inserted integer;
begin
  insert into public.visitor_daily_uniques (
    event_day, path, device_category, approximate_country, visitor_digest
  )
  values (
    (new.event_at at time zone 'UTC')::date,
    new.path,
    new.device_category,
    coalesce(new.approximate_country, ''),
    new.visitor_digest
  )
  on conflict do nothing;
  get diagnostics unique_inserted = row_count;

  insert into public.daily_analytics (
    event_day, path, device_category, approximate_country, event_count, unique_visitors
  )
  values (
    (new.event_at at time zone 'UTC')::date,
    new.path,
    new.device_category,
    coalesce(new.approximate_country, ''),
    1,
    unique_inserted
  )
  on conflict (event_day, path, device_category, approximate_country)
  do update set
    event_count = public.daily_analytics.event_count + 1,
    unique_visitors = public.daily_analytics.unique_visitors + unique_inserted,
    updated_at = now();
  return new;
end;
$$;
create trigger visitor_events_daily_aggregate
after insert on public.visitor_events
for each row execute function public.aggregate_visitor_event();

create table public.vaccination_sessions (
  id uuid primary key default gen_random_uuid(),
  session_date date not null,
  starts_at time not null,
  ends_at time not null,
  capacity integer not null check (capacity > 0),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (session_date, starts_at)
);

create table public.vaccination_registrations (
  id uuid primary key default gen_random_uuid(),
  booking_token_hash text not null unique,
  identity_hash text not null,
  full_name text not null,
  email text,
  phone text not null,
  status text not null default 'confirmed'
    check (status in ('pending', 'confirmed', 'cancelled')),
  consent_privacy_at timestamptz not null,
  consent_booking_terms_at timestamptz not null,
  version integer not null default 1,
  internal_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vaccination_registrations_active_identity_uidx
  on public.vaccination_registrations(identity_hash)
  where status in ('pending', 'confirmed');
create index vaccination_registrations_created_at_idx
  on public.vaccination_registrations(created_at desc);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null unique
    references public.vaccination_registrations(id) on delete restrict,
  session_id uuid not null references public.vaccination_sessions(id) on delete restrict,
  status text not null default 'confirmed'
    check (status in ('pending', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index appointments_session_status_idx on public.appointments(session_id, status);

create table public.uploaded_documents (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null
    references public.vaccination_registrations(id) on delete cascade,
  object_path text not null unique,
  original_filename text not null,
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size integer not null check (file_size > 0 and file_size <= 8388608),
  created_at timestamptz not null default now()
);

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  name text,
  email text,
  category text not null check (category in ('website', 'accessibility', 'service', 'other')),
  message text not null,
  status text not null default 'new' check (status in ('new', 'reviewing', 'resolved')),
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  request_id text,
  created_at timestamptz not null default now()
);
create index audit_logs_created_at_idx on public.audit_logs(created_at desc);

create table public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

create table public.request_rate_limits (
  key_hash text primary key,
  window_start timestamptz not null,
  request_count integer not null check (request_count > 0),
  expires_at timestamptz not null
);

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_count integer;
begin
  if p_limit < 1 or p_window_seconds < 1 or length(p_key) <> 64 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.request_rate_limits(key_hash, window_start, request_count, expires_at)
  values (p_key, now(), 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key_hash) do update set
    window_start = case
      when public.request_rate_limits.window_start
        <= now() - make_interval(secs => p_window_seconds) then now()
      else public.request_rate_limits.window_start
    end,
    request_count = case
      when public.request_rate_limits.window_start
        <= now() - make_interval(secs => p_window_seconds) then 1
      else public.request_rate_limits.request_count + 1
    end,
    expires_at = now() + make_interval(secs => p_window_seconds)
  returning request_count into current_count;
  return current_count <= p_limit;
end;
$$;

create or replace function public.create_vaccination_booking(
  p_full_name text,
  p_email text,
  p_phone text,
  p_identity_hash text,
  p_session_id uuid,
  p_booking_token_hash text,
  p_documents jsonb
)
returns table(registration_id uuid, appointment_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_session public.vaccination_sessions%rowtype;
  new_registration_id uuid;
  new_appointment_id uuid;
begin
  if coalesce((
    select (value ->> 'enabled')::boolean
    from public.site_settings
    where key = 'booking'
  ), false) is not true then
    raise exception 'BOOKING_DISABLED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_identity_hash, 0));
  select * into target_session
  from public.vaccination_sessions
  where id = p_session_id and active
    and session_date >= (now() at time zone 'Asia/Kolkata')::date
  for update;
  if not found then
    raise exception 'SESSION_UNAVAILABLE';
  end if;

  if exists (
    select 1 from public.vaccination_registrations
    where identity_hash = p_identity_hash and status in ('pending', 'confirmed')
  ) then
    raise exception 'DUPLICATE_BOOKING';
  end if;

  if (
    select count(*)
    from public.appointments a
    where a.session_id = p_session_id and a.status in ('pending', 'confirmed')
  ) >= target_session.capacity then
    raise exception 'SESSION_FULL';
  end if;

  insert into public.vaccination_registrations (
    booking_token_hash, identity_hash, full_name, email, phone,
    consent_privacy_at, consent_booking_terms_at
  )
  values (
    p_booking_token_hash, p_identity_hash, p_full_name, nullif(p_email, ''),
    p_phone, now(), now()
  )
  returning id into new_registration_id;

  insert into public.appointments(registration_id, session_id, status)
  values (new_registration_id, p_session_id, 'confirmed')
  returning id into new_appointment_id;

  insert into public.uploaded_documents (
    registration_id, object_path, original_filename, mime_type, file_size
  )
  select
    new_registration_id,
    item ->> 'path',
    item ->> 'name',
    item ->> 'type',
    (item ->> 'size')::integer
  from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb)) as item;

  insert into public.audit_logs(action, entity_type, entity_id, after_data)
  values (
    'booking.created',
    'vaccination_registration',
    new_registration_id::text,
    jsonb_build_object('appointment_id', new_appointment_id, 'status', 'confirmed')
  );

  return query select new_registration_id, new_appointment_id;
end;
$$;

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
  old_session_id uuid;
begin
  select a.* into current_appointment
  from public.appointments a
  join public.vaccination_registrations r on r.id = a.registration_id
  where r.booking_token_hash = p_booking_token_hash and r.status = 'confirmed'
  for update of a;
  if not found then
    raise exception 'BOOKING_NOT_FOUND';
  end if;

  old_session_id := current_appointment.session_id;
  if p_action = 'cancel' then
    perform 1 from public.vaccination_sessions where id = old_session_id for update;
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

  perform 1
  from public.vaccination_sessions
  where id in (old_session_id, p_new_session_id)
  order by id
  for update;

  select * into new_session
  from public.vaccination_sessions
  where id = p_new_session_id and active
    and session_date >= (now() at time zone 'Asia/Kolkata')::date;
  if not found then
    raise exception 'SESSION_UNAVAILABLE';
  end if;

  if p_new_session_id <> old_session_id and (
    select count(*) from public.appointments
    where session_id = p_new_session_id and status in ('pending', 'confirmed')
  ) >= new_session.capacity then
    raise exception 'SESSION_FULL';
  end if;

  update public.appointments
  set session_id = p_new_session_id, updated_at = now()
  where id = current_appointment.id;
  update public.vaccination_registrations
  set updated_at = now(), version = version + 1
  where id = current_appointment.registration_id;
  insert into public.audit_logs(action, entity_type, entity_id, before_data, after_data)
    values ('booking.rescheduled_by_holder', 'vaccination_registration',
      current_appointment.registration_id::text,
      jsonb_build_object('session_id', old_session_id),
      jsonb_build_object('session_id', p_new_session_id, 'reason', left(coalesce(p_reason, ''), 500)));
  return true;
end;
$$;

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
  select
    s.id,
    s.session_date,
    s.starts_at,
    s.ends_at,
    greatest(
      0,
      s.capacity - (
        select count(*)::integer
        from public.appointments a
        where a.session_id = s.id and a.status in ('pending', 'confirmed')
      )
    )
  from public.vaccination_sessions s
  where s.active
    and coalesce((
      select (value ->> 'enabled')::boolean
      from public.site_settings
      where key = 'booking'
    ), false)
    and s.session_date >= greatest(p_from_date, (now() at time zone 'Asia/Kolkata')::date)
    and s.capacity > (
      select count(*)::integer
      from public.appointments a
      where a.session_id = s.id and a.status in ('pending', 'confirmed')
    )
  order by s.session_date, s.starts_at
  limit 120;
$$;

create or replace function public.admin_update_vaccination_registration(
  p_registration_id uuid,
  p_expected_version integer,
  p_changes jsonb,
  p_actor_id uuid
)
returns table(id uuid, version integer, status text, updated_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_record public.vaccination_registrations%rowtype;
  current_appointment public.appointments%rowtype;
  new_status text;
  new_session_id uuid;
  target_session public.vaccination_sessions%rowtype;
  old_snapshot jsonb;
  new_snapshot jsonb;
begin
  if not public.has_permission('registrations:write') then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if p_actor_id is distinct from auth.uid() then
    raise exception 'ACTOR_MISMATCH';
  end if;
  if p_changes is null
    or (p_changes - array['full_name', 'email', 'phone', 'internal_notes', 'status', 'session_id']) <> '{}'::jsonb then
    raise exception 'INVALID_FIELDS';
  end if;

  select * into current_record
  from public.vaccination_registrations
  where vaccination_registrations.id = p_registration_id
  for update;
  if not found or current_record.version <> p_expected_version then
    raise exception 'VERSION_CONFLICT';
  end if;

  select * into current_appointment
  from public.appointments
  where registration_id = p_registration_id
  for update;

  new_status := coalesce(p_changes ->> 'status', current_record.status);
  if new_status not in ('pending', 'confirmed', 'cancelled') then
    raise exception 'INVALID_STATUS';
  end if;
  new_session_id := coalesce((p_changes ->> 'session_id')::uuid, current_appointment.session_id);

  if new_status = 'confirmed' or new_session_id is distinct from current_appointment.session_id then
    perform 1
    from public.vaccination_sessions
    where id in (current_appointment.session_id, new_session_id)
    order by id
    for update;
    select * into target_session
    from public.vaccination_sessions
    where id = new_session_id and active
      and session_date >= (now() at time zone 'Asia/Kolkata')::date;
    if not found then
      raise exception 'SESSION_UNAVAILABLE';
    end if;
    if new_status = 'confirmed' and (
      select count(*) from public.appointments
      where session_id = new_session_id
        and status in ('pending', 'confirmed')
        and id <> current_appointment.id
    ) >= target_session.capacity then
      raise exception 'SESSION_FULL';
    end if;
  end if;

  old_snapshot := jsonb_build_object(
    'full_name', current_record.full_name,
    'email', current_record.email,
    'phone', current_record.phone,
    'status', current_record.status,
    'internal_notes', current_record.internal_notes,
    'session_id', current_appointment.session_id,
    'version', current_record.version
  );
  update public.vaccination_registrations
  set
    full_name = coalesce(p_changes ->> 'full_name', full_name),
    email = case when p_changes ? 'email' then nullif(p_changes ->> 'email', '') else email end,
    phone = coalesce(p_changes ->> 'phone', phone),
    internal_notes = coalesce(p_changes ->> 'internal_notes', internal_notes),
    status = new_status,
    version = version + 1,
    updated_at = now()
  where vaccination_registrations.id = p_registration_id;
  update public.appointments
  set
    session_id = new_session_id,
    status = new_status,
    updated_at = now()
  where registration_id = p_registration_id;

  new_snapshot := jsonb_build_object(
    'full_name', coalesce(p_changes ->> 'full_name', current_record.full_name),
    'email', case when p_changes ? 'email' then nullif(p_changes ->> 'email', '') else current_record.email end,
    'phone', coalesce(p_changes ->> 'phone', current_record.phone),
    'status', new_status,
    'internal_notes', coalesce(p_changes ->> 'internal_notes', current_record.internal_notes),
    'session_id', new_session_id,
    'version', current_record.version + 1
  );
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    p_actor_id, 'registration.updated', 'vaccination_registration',
    p_registration_id::text, old_snapshot, new_snapshot
  );
  return query
  select r.id, r.version, r.status, r.updated_at
  from public.vaccination_registrations r
  where r.id = p_registration_id;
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
  booked_count integer;
  existing_session public.vaccination_sessions%rowtype;
begin
  if not public.has_permission('registrations:write') then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if p_session_date < (now() at time zone 'Asia/Kolkata')::date
    or p_starts_at is null or p_ends_at <= p_starts_at
    or p_capacity < 1 or p_capacity > 10000 then
    raise exception 'INVALID_SESSION';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_session_date::text, 0));
  if p_session_id is not null then
    select * into existing_session from public.vaccination_sessions
      where vaccination_sessions.id = p_session_id
      for update;
    if not found then raise exception 'SESSION_NOT_FOUND'; end if;
    select count(*)::integer into booked_count from public.appointments
      where session_id = p_session_id and status in ('pending', 'confirmed');
    if p_capacity < booked_count then raise exception 'CAPACITY_BELOW_BOOKINGS'; end if;
    if booked_count > 0 and (
      existing_session.session_date is distinct from p_session_date
      or existing_session.starts_at is distinct from p_starts_at
      or existing_session.ends_at is distinct from p_ends_at
    ) then
      raise exception 'SESSION_HAS_BOOKINGS';
    end if;
    if exists (
      select 1 from public.vaccination_sessions s
      where s.session_date = p_session_date
        and s.id <> p_session_id
        and s.starts_at < p_ends_at
        and s.ends_at > p_starts_at
    ) then
      raise exception 'SESSION_OVERLAP';
    end if;
    update public.vaccination_sessions
    set session_date = p_session_date, starts_at = p_starts_at,
      ends_at = p_ends_at, capacity = p_capacity, active = p_active, updated_at = now()
    where vaccination_sessions.id = p_session_id
    returning vaccination_sessions.id into selected_id;
  else
    if exists (
      select 1 from public.vaccination_sessions s
      where s.session_date = p_session_date
        and s.starts_at < p_ends_at
        and s.ends_at > p_starts_at
    ) then
      raise exception 'SESSION_OVERLAP';
    end if;
    insert into public.vaccination_sessions(session_date, starts_at, ends_at, capacity, active, created_by)
    values (p_session_date, p_starts_at, p_ends_at, p_capacity, p_active, auth.uid())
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
      'capacity', p_capacity,
      'active', p_active
    )
  );
  return query select s.id, s.session_date, s.starts_at, s.ends_at, s.capacity, s.active
    from public.vaccination_sessions s where s.id = selected_id;
end;
$$;

create or replace function public.audit_visitor_metadata_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.metadata_override is distinct from new.metadata_override then
    insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
    values (
      auth.uid(), 'visitor.metadata_corrected', 'visitor_event', new.id::text,
      old.metadata_override, new.metadata_override
    );
  end if;
  return new;
end;
$$;
create trigger visitor_metadata_change_audit
before update of metadata_override on public.visitor_events
for each row execute function public.audit_visitor_metadata_change();

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  old_record jsonb;
  new_record jsonb;
  record_key text;
begin
  old_record := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  new_record := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  record_key := coalesce(new_record ->> 'id', new_record ->> 'key', new_record ->> 'slug',
    old_record ->> 'id', old_record ->> 'key', old_record ->> 'slug');
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    auth.uid(),
    lower(tg_table_name) || '.' || lower(tg_op),
    tg_table_name,
    record_key,
    old_record,
    new_record
  );
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger hospital_pages_audit
after insert or update or delete on public.hospital_pages
for each row execute function public.audit_row_change();
create trigger announcements_audit
after insert or update or delete on public.announcements
for each row execute function public.audit_row_change();
create trigger feedback_audit
after update on public.feedback
for each row execute function public.audit_row_change();
create trigger profiles_audit
after update on public.profiles
for each row execute function public.audit_row_change();
create trigger roles_audit
after update on public.roles
for each row execute function public.audit_row_change();
create trigger site_settings_audit
after update on public.site_settings
for each row execute function public.audit_row_change();

create or replace function public.purge_retained_data()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  visitor_days integer;
  feedback_days integer;
  deleted_visitors bigint;
  deleted_feedback bigint;
begin
  select greatest(30, least(3650, coalesce((value ->> 'visitor_events_days')::integer, 365)))
    into visitor_days from public.site_settings where key = 'retention';
  select greatest(30, least(3650, coalesce((value ->> 'feedback_days')::integer, 365)))
    into feedback_days from public.site_settings where key = 'retention';
  visitor_days := coalesce(visitor_days, 365);
  feedback_days := coalesce(feedback_days, 365);

  delete from public.visitor_events where event_at < now() - make_interval(days => visitor_days);
  get diagnostics deleted_visitors = row_count;
  delete from public.visitor_daily_uniques
    where event_day < (now() - make_interval(days => visitor_days))::date;
  delete from public.daily_analytics
    where event_day < (now() - make_interval(days => visitor_days))::date;
  delete from public.feedback where created_at < now() - make_interval(days => feedback_days);
  get diagnostics deleted_feedback = row_count;
  return jsonb_build_object(
    'deleted_visitor_events', deleted_visitors,
    'deleted_feedback', deleted_feedback,
    'visitor_retention_days', visitor_days,
    'feedback_retention_days', feedback_days
  );
end;
$$;

alter table public.roles enable row level security;
alter table public.profiles enable row level security;
alter table public.hospital_pages enable row level security;
alter table public.announcements enable row level security;
alter table public.visitor_events enable row level security;
alter table public.daily_analytics enable row level security;
alter table public.visitor_daily_uniques enable row level security;
alter table public.vaccination_sessions enable row level security;
alter table public.vaccination_registrations enable row level security;
alter table public.appointments enable row level security;
alter table public.uploaded_documents enable row level security;
alter table public.feedback enable row level security;
alter table public.audit_logs enable row level security;
alter table public.site_settings enable row level security;
alter table public.request_rate_limits enable row level security;

create policy "Staff can view roles" on public.roles for select to authenticated using (true);
create policy "Staff can view own profile" on public.profiles for select to authenticated
  using (id = auth.uid() or public.has_permission('admins:manage'));
create policy "Public can view published pages" on public.hospital_pages for select to anon, authenticated
  using (published or public.has_permission('content:read'));
create policy "Content staff can manage pages" on public.hospital_pages for all to authenticated
  using (public.has_permission('content:write'))
  with check (public.has_permission('content:write'));
create policy "Public can view current announcements" on public.announcements for select to anon, authenticated
  using (
    published and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
    or public.has_permission('content:read')
  );
create policy "Content staff can manage announcements" on public.announcements for all to authenticated
  using (public.has_permission('content:write'))
  with check (public.has_permission('content:write'));
create policy "Analytics staff can view events" on public.visitor_events for select to authenticated
  using (public.has_permission('analytics:read'));
create policy "Analytics staff can correct event metadata" on public.visitor_events for update to authenticated
  using (public.has_permission('analytics:write'))
  with check (public.has_permission('analytics:write'));
create policy "Analytics staff can view daily analytics" on public.daily_analytics for select to authenticated
  using (public.has_permission('analytics:read'));
create policy "Analytics staff can view unique visitor totals" on public.visitor_daily_uniques for select to authenticated
  using (public.has_permission('analytics:read'));
create policy "Public can view available future sessions" on public.vaccination_sessions for select to anon, authenticated
  using (active and session_date >= (now() at time zone 'Asia/Kolkata')::date or public.has_permission('registrations:read'));
create policy "Registration staff can manage sessions" on public.vaccination_sessions for all to authenticated
  using (public.has_permission('registrations:write'))
  with check (public.has_permission('registrations:write'));
create policy "Registration staff can read registrations" on public.vaccination_registrations for select to authenticated
  using (public.has_permission('registrations:read'));
create policy "Registration staff can update registrations" on public.vaccination_registrations for update to authenticated
  using (public.has_permission('registrations:write'))
  with check (public.has_permission('registrations:write'));
create policy "Registration staff can view appointments" on public.appointments for select to authenticated
  using (public.has_permission('registrations:read'));
create policy "Registration staff can manage appointments" on public.appointments for update to authenticated
  using (public.has_permission('registrations:write'))
  with check (public.has_permission('registrations:write'));
create policy "Registration staff can view document metadata" on public.uploaded_documents for select to authenticated
  using (public.has_permission('registrations:read'));
create policy "Feedback staff can view feedback" on public.feedback for select to authenticated
  using (public.has_permission('feedback:read'));
create policy "Feedback staff can update feedback" on public.feedback for update to authenticated
  using (public.has_permission('feedback:read'))
  with check (public.has_permission('feedback:read'));
create policy "Audit staff can view audit log" on public.audit_logs for select to authenticated
  using (public.has_permission('audit:read'));
create policy "Settings staff can view site settings" on public.site_settings for select to authenticated
  using (public.has_permission('settings:manage'));

revoke all on public.request_rate_limits from anon, authenticated;
revoke all on public.vaccination_registrations from anon;
revoke all on public.appointments from anon;
revoke all on public.uploaded_documents from anon, authenticated;
revoke all on public.audit_logs from anon, authenticated;
revoke all on public.visitor_events from anon;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
grant execute on function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb) to service_role;
grant execute on function public.manage_vaccination_booking(text, text, uuid, text) to service_role;
grant execute on function public.list_available_vaccination_sessions(date) to anon, authenticated;
grant execute on function public.admin_update_vaccination_registration(uuid, integer, jsonb, uuid) to authenticated;
grant execute on function public.admin_save_vaccination_session(uuid, date, time, time, integer, boolean) to authenticated;
revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.manage_vaccination_booking(text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_update_vaccination_registration(uuid, integer, jsonb, uuid) from public, anon;
revoke all on function public.admin_save_vaccination_session(uuid, date, time, time, integer, boolean) from public, anon;
grant execute on function public.purge_retained_data() to service_role;
revoke all on function public.purge_retained_data() from public, anon, authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'vaccination-documents',
  'vaccination-documents',
  false,
  8388608,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 8388608,
  allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

create policy "Authorized registration staff read private vaccination documents"
on storage.objects for select to authenticated
using (
  bucket_id = 'vaccination-documents'
  and public.has_permission('registrations:read')
);

insert into public.roles(name, permissions, is_super_admin)
values
  ('administrator', '{
    "content:read": true, "content:write": true,
    "registrations:read": true, "registrations:write": true,
    "analytics:read": true, "analytics:write": true,
    "feedback:read": true, "audit:read": true, "reports:export": true,
    "settings:manage": false, "admins:manage": false
  }'::jsonb, false),
  ('super_admin', '{}'::jsonb, true)
on conflict (name) do nothing;

insert into public.hospital_pages(slug, title, body, published)
values
  ('about', 'About Us', '{"summary":"Hospital information to be reviewed and approved by authorised hospital staff."}'::jsonb, true),
  ('courses', 'Courses Offered', '{"summary":"Current course notices will be published after verification."}'::jsonb, true),
  ('services', 'Services', '{"summary":"Confirm service availability with the hospital."}'::jsonb, true),
  ('infrastructure', 'Infrastructure', '{"summary":"Verified facility information will be published here."}'::jsonb, true),
  ('future', 'Plans for Future', '{"summary":"Official future initiatives will be published here."}'::jsonb, true),
  ('contact', 'Contact', '{"summary":"Contact details are subject to official verification."}'::jsonb, true)
on conflict (slug) do nothing;

insert into public.site_settings(key, value)
values
  ('retention', '{"visitor_events_days":365,"feedback_days":365,"cancelled_registration_days":365}'::jsonb),
  ('analytics', '{"enabled":true,"geolocation_enabled":false}'::jsonb),
  ('booking', '{"enabled":false}'::jsonb)
on conflict (key) do nothing;

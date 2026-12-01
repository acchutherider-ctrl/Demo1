alter table public.vaccination_registrations
  add column terms_accepted boolean not null default false,
  add column accepted_terms_count integer not null default 0
    check (accepted_terms_count between 0 and 34),
  add column consent_given boolean not null default false,
  add column terms_version text,
  add column consent_timestamp timestamptz,
  add constraint vaccination_registrations_terms_consent_consistent_check check (
    (
      terms_accepted
      and accepted_terms_count = 34
      and consent_given
      and terms_version = 'yellow-fever-terms-v1'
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

drop function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb);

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
  p_consent_timestamp timestamptz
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
  if p_terms_accepted is distinct from true
    or p_accepted_terms_count is distinct from 34
    or p_consent_given is distinct from true
    or p_terms_version is distinct from 'yellow-fever-terms-v1'
    or p_consent_timestamp is null
    or p_consent_timestamp > now()
    or p_consent_timestamp < now() - interval '4 hours' then
    raise exception 'TERMS_CONSENT_REQUIRED';
  end if;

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
    consent_privacy_at, consent_booking_terms_at,
    terms_accepted, accepted_terms_count, consent_given, terms_version, consent_timestamp
  )
  values (
    p_booking_token_hash, p_identity_hash, p_full_name, nullif(p_email, ''),
    p_phone, now(), now(), true, 34, true, p_terms_version, p_consent_timestamp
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
    jsonb_build_object(
      'appointment_id', new_appointment_id,
      'status', 'confirmed',
      'terms_version', p_terms_version,
      'accepted_terms_count', 34,
      'consent_given', true
    )
  );

  return query select new_registration_id, new_appointment_id;
end;
$$;

grant execute on function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb, boolean, integer, boolean, text, timestamptz) to service_role;
revoke all on function public.create_vaccination_booking(text, text, text, text, uuid, text, jsonb, boolean, integer, boolean, text, timestamptz) from public, anon, authenticated;

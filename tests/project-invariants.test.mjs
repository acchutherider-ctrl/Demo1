import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), "utf8");
const migration = read("supabase/migrations/202610270001_initial_schema.sql");
const adminMigration = read("supabase/migrations/202610270002_seed_super_admin.sql");
const termsMigration = read("supabase/migrations/202610280001_yellow_fever_terms_consent.sql");
const termsV2Migration = read("supabase/migrations/202611130001_yellow_fever_terms_v2.sql");
const termsV3Migration = read("supabase/migrations/202611130002_yellow_fever_terms_v3.sql");
const calendarMigration = read("supabase/migrations/202611130003_yellow_fever_appointment_calendar.sql");
const timeWindowMigration = read("supabase/migrations/202611130004_yellow_fever_appointment_time_windows.sql");

test("the public website has exactly the six requested feature tiles", () => {
  const page = read("src/app/page.tsx");
  const cards = page.match(/title: "(About Us|Courses Offered|Services|Infrastructure|Plans for Future|Contact)"/g) ?? [];
  assert.equal(cards.length, 6);
  for (const label of ["About Us", "Courses Offered", "Services", "Infrastructure", "Plans for Future", "Contact"]) {
    assert.ok(page.includes(`"${label}"`), `missing navigation label ${label}`);
  }
});

test("the supplied hospital emblem and entrance image are present and used", () => {
  const page = read("src/app/page.tsx");
  assert.ok(page.includes("/images/hospital-emblem.png"));
  assert.ok(page.includes("/images/hospital-entrance.png"));
  assert.ok(statSync(join(root, "public/images/hospital-emblem.png")).size > 0);
  assert.ok(statSync(join(root, "public/images/hospital-entrance.png")).size > 0);
});

test("booking has database-level duplicate and capacity protection", () => {
  assert.match(migration, /create unique index vaccination_registrations_active_identity_uidx[\s\S]*?where status in \('pending', 'confirmed'\)/i);
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(p_identity_hash, 0\)\)/);
  assert.match(migration, /where a\.session_id = p_session_id and a\.status in \('pending', 'confirmed'\)[\s\S]*?>= target_session\.capacity/i);
  assert.match(migration, /for update;/i);
});

test("sensitive tables use RLS and the document bucket is private", () => {
  for (const table of ["vaccination_registrations", "appointments", "uploaded_documents", "audit_logs", "visitor_events"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`, "i"));
  }
  assert.match(migration, /'vaccination-documents',\s*'vaccination-documents',\s*false/i);
});

test("analytics is consent gated and does not persist raw IP addresses", () => {
  const analytics = read("src/app/api/analytics/event/route.ts");
  assert.match(analytics, /cvrg_analytics_consent/);
  assert.match(analytics, /visitor_digest:\s*visitorDigest/);
  assert.doesNotMatch(migration, /\bip_address\b/i);
  assert.match(read("src/components/analytics-consent.tsx"), /Allow analytics/);
  assert.match(read("src/components/analytics-consent.tsx"), /Decline/);
});

test("service credentials stay in server-side modules and are not exposed in client components", () => {
  for (const path of ["src/components/admin-forms.tsx", "src/components/admin-workspaces.tsx", "src/components/vaccination-forms.tsx", "src/components/analytics-consent.tsx"]) {
    assert.doesNotMatch(read(path), /SUPABASE_SERVICE_ROLE_KEY/);
  }
  assert.match(read("src/lib/supabase/rest.ts"), /import "server-only"/);
  assert.match(read(".env.example"), /^SUPABASE_SERVICE_ROLE_KEY=/m);
});

test("CSP allows React development eval only in development mode", () => {
  const config = read("next.config.ts");
  assert.match(config, /const isDev = process\.env\.NODE_ENV === "development"/);
  assert.match(config, /script-src 'self' 'unsafe-inline'\$\{isDev \? " 'unsafe-eval'" : ""\}/);
});

test("Supabase migrations and offline demo auth do not provide default admin credentials", () => {
  assert.doesNotMatch(adminMigration, /insert\s+into\s+auth\.users/i);
  assert.doesNotMatch(adminMigration, /encrypted_password/i);
  const demoAuth = read("src/lib/demo-auth.ts");
  assert.doesNotMatch(demoAuth, /process\.env\.SUPER_ADMIN_(EMAIL|PASSWORD)\s*\?\?/);
  assert.match(demoAuth, /creds !== null/);
  assert.match(read(".env.example"), /^SUPER_ADMIN_EMAIL=$/m);
  assert.match(read(".env.example"), /^SUPER_ADMIN_PASSWORD=$/m);
});

test("localhost demo uses loopback-only rate limits and explains missing staff auth setup", () => {
  const security = read("src/lib/security.ts");
  const login = read("src/app/api/auth/login/route.ts");
  assert.match(security, /LOCAL_DEMO_MODE === "true"/);
  assert.match(security, /Local demo security is only available on this computer/);
  assert.match(login, /isSupabaseConfigured\(\)/);
  assert.match(login, /Connect the hospital-approved Supabase project/);
  assert.match(read("Prepare Local Demo.ps1"), /RATE_LIMIT_SECRET/);
});

test("Yellow Fever terms list contains each of the 29 individually accepted terms", () => {
  const terms = read("src/components/yellow-fever-terms.tsx");
  const numbers = [...terms.matchAll(/\{ number: (\d+), content:/g)].map((match) => Number(match[1]));
  assert.deepEqual(numbers, Array.from({ length: 29 }, (_, index) => index + 1));
  assert.match(terms, /selected 30-minute appointment window[\s\S]*10:00 AM to 4:30 PM[\s\S]*1:00 PM to 2:00 PM/);
  assert.match(terms, /Children must be accompanied by their parents and bring their previous vaccination details/);
  assert.match(terms, /current passport/);
  assert.match(terms, /cvrghkaryfvcenter@gmail\.com/);
  assert.match(terms, /Tuesdays or Thursdays/);
  assert.match(terms, /lactating mother with a baby under 6 months old/);
  assert.match(terms, /child is younger than 9 months/i);
  assert.match(terms, /Walk-ins will also be accommodated, subject to vaccine availability/);
  assert.match(terms, /terms-adverse-reactions-link[\s\S]*href="#adverse-reactions">View adverse reactions/);
  assert.match(terms, /id="adverse-reactions"[\s\S]*<ul>[\s\S]*Local reactions[\s\S]*Generalized adverse reactions/);
  assert.match(terms, /acceptedCount !== 29/);
  assert.match(terms, /terms\.slice\(20\)\.map/);
  assert.doesNotMatch(terms, /Protective face mask is compulsory|King Institute of Preventive Medicine|For AEFI|grievance card|younger than 12 months|DO NOT PROCEED WITH ONLINE REGISTRATION IF|severe allergic reaction to a previous yellow fever vaccine|allergy to kanamycin or erythromycin|baby between 6 and 9 months old/);
  assert.match(terms, /FOR PERSONS WITHOUT AN ONLINE APPOINTMENT/);
  assert.match(terms, /I HAVE READ AND UNDERSTOOD ALL 29 TERMS AND CONDITIONS/);
  assert.match(terms, /I HAVE READ, UNDERSTOOD AND AGREE TO ALL THE ABOVE TERMS AND CONDITIONS/);
  assert.match(terms, /I GIVE CONSENT FOR VACCINATION/);
  assert.match(terms, /disabled=\{!complete \|\| updating\}/);
  assert.doesNotMatch(terms, /Select All/i);
});

test("registration and booking APIs require a complete server-signed terms flow", () => {
  const registrationPage = read("src/app/vaccination/page.tsx");
  const acceptanceApi = read("src/app/api/vaccination/terms/accept/route.ts");
  const bookingApi = read("src/app/api/vaccination/book/route.ts");
  assert.match(registrationPage, /hasCompleteTermsAcceptance\(acceptance\)[\s\S]*?redirect\("\/vaccination\/terms"\)/);
  assert.match(acceptanceApi, /keys\.includes\("termNumber"\)/);
  assert.match(acceptanceApi, /termsComplete/);
  assert.match(bookingApi, /hasCompleteTermsAcceptance\(termsAcceptance\)/);
  assert.match(bookingApi, /p_accepted_terms_count:\s*YELLOW_FEVER_TERMS_COUNT/);
  assert.match(bookingApi, /p_terms_version:\s*YELLOW_FEVER_TERMS_VERSION/);
});

test("booking migration stores complete consent with a server-generated timestamp", () => {
  for (const column of ["terms_accepted", "accepted_terms_count", "consent_given", "terms_version", "consent_timestamp"]) {
    assert.match(termsMigration, new RegExp(`add column ${column}`, "i"));
  }
  assert.match(termsMigration, /p_accepted_terms_count is distinct from 34/i);
  assert.match(termsMigration, /p_terms_version is distinct from 'yellow-fever-terms-v1'/i);
  assert.match(termsMigration, /terms_accepted, accepted_terms_count, consent_given, terms_version, consent_timestamp[\s\S]*?true, 34, true, p_terms_version, p_consent_timestamp/i);
  assert.match(termsMigration, /p_consent_timestamp < now\(\) - interval '4 hours'/i);
  assert.match(termsMigration, /grant execute on function public\.create_vaccination_booking[\s\S]*?to service_role/i);
  assert.doesNotMatch(termsMigration, /disable row level security/i);
});

test("Yellow Fever terms v2 migration preserves existing v1 registrations", () => {
  assert.match(termsV2Migration, /accepted_terms_count = 31 and terms_version = 'yellow-fever-terms-v2'/i);
  assert.match(termsV2Migration, /accepted_terms_count = 34 and terms_version = 'yellow-fever-terms-v1'/i);
  assert.match(termsV2Migration, /p_accepted_terms_count is distinct from 31/i);
  assert.match(termsV2Migration, /p_terms_version is distinct from 'yellow-fever-terms-v2'/i);
  assert.match(termsV2Migration, /true, 31, true, p_terms_version, p_consent_timestamp/i);
});

test("Yellow Fever terms v3 updates consent count while preserving earlier registrations", () => {
  const consent = read("src/lib/terms-consent.ts");
  assert.match(consent, /YELLOW_FEVER_TERMS_VERSION = "yellow-fever-terms-v4"/);
  assert.match(consent, /YELLOW_FEVER_TERMS_COUNT = 29/);
  assert.match(termsV3Migration, /accepted_terms_count = 29 and terms_version = 'yellow-fever-terms-v3'/i);
  assert.match(termsV3Migration, /accepted_terms_count = 31 and terms_version = 'yellow-fever-terms-v2'/i);
  assert.match(termsV3Migration, /accepted_terms_count = 34 and terms_version = 'yellow-fever-terms-v1'/i);
  assert.match(termsV3Migration, /p_accepted_terms_count is distinct from 29/i);
  assert.match(termsV3Migration, /p_terms_version is distinct from 'yellow-fever-terms-v3'/i);
  assert.match(termsV3Migration, /true, 29, true, p_terms_version, p_consent_timestamp/i);
  assert.match(timeWindowMigration, /accepted_terms_count = 29 and terms_version = 'yellow-fever-terms-v4'/i);
  assert.match(timeWindowMigration, /accepted_terms_count = 29 and terms_version = 'yellow-fever-terms-v3'/i);
});

test("Yellow Fever bookings collect encrypted Aadhaar and private address-proof PDFs", () => {
  const form = read("src/components/vaccination-forms.tsx");
  const booking = read("src/app/api/vaccination/book/route.ts");
  const security = read("src/lib/security.ts");
  const page = read("src/app/vaccination/page.tsx");
  assert.match(form, /name="aadhaarNumber"[^>]*required/);
  assert.match(form, /name="aadhaarDocument" type="file" accept="\.pdf,application\/pdf" required/);
  assert.match(form, /Supporting documents for address proof/);
  assert.match(form, /Select an appointment date/);
  assert.match(form, /Slots Available/);
  assert.match(form, /Appointment window: \{formatTime\(confirmation\.sessionTime\)\}–\{formatTime\(getAppointmentSlotEnd/);
  assert.match(booking, /encryptAadhaarNumber\(parsed\.data\.aadhaarNumber\)/);
  assert.match(booking, /p_aadhaar_ciphertext/);
  assert.match(security, /createCipheriv\("aes-256-gcm"/);
  assert.match(security, /AADHAAR_ENCRYPTION_KEY/);
  assert.match(read(".env.example"), /^AADHAAR_ENCRYPTION_KEY=/m);
  assert.doesNotMatch(page, /Manage an existing booking/);
});

test("appointment calendar enforces official holidays and atomic 40-person sessions", () => {
  const calendarApi = read("src/app/api/vaccination/sessions/route.ts");
  const booking = read("src/app/api/vaccination/book/route.ts");
  const adminSessions = read("src/app/api/admin/sessions/route.ts");
  assert.match(calendarMigration, /create table public\.government_holidays/i);
  assert.match(calendarMigration, /holiday_type in \('general', 'local_closure'\)/i);
  assert.match(calendarMigration, /source_notification text not null/i);
  assert.match(calendarMigration, /extract\(isodow from d\)::integer in \(1, 3, 5\)/i);
  assert.match(calendarMigration, /capacity <= 40/i);
  assert.match(calendarMigration, /pg_advisory_xact_lock\(hashtextextended\(p_identity_hash, 0\)\)/i);
  assert.match(calendarMigration, /booked_count < capacity/i);
  assert.match(calendarMigration, /status = 'open'/i);
  assert.match(calendarMigration, /not exists \([\s\S]*government_holidays/i);
  assert.match(calendarMigration, /admin_vaccination_month_report/i);
  assert.match(calendarApi, /ensure_vaccination_calendar_sessions/);
  assert.match(booking, /p_session_id: parsed\.data\.sessionId/);
  assert.match(timeWindowMigration, /create or replace function public\.list_vaccination_time_slots/i);
  assert.match(timeWindowMigration, /capacity = 5/);
  assert.match(timeWindowMigration, /daily_bookings >= 40/);
  assert.match(timeWindowMigration, /hashtextextended\(selected_session_date::text, 2\)/);
  assert.match(timeWindowMigration, /session_date[\s\S]*time '14:00'[\s\S]*time '16:00'/);
  assert.match(timeWindowMigration, /p_terms_version is distinct from 'yellow-fever-terms-v4'/);
  assert.match(adminSessions, /capacity !== APPOINTMENT_SLOT_CAPACITY/);
  assert.match(adminSessions, /getAppointmentSlotEnd\(startsAt\)/);
});

test("appointment schedule uses 30-minute windows, 1–2 PM lunch, and a 40-booking daily cap", () => {
  const schedule = read("src/lib/vaccination-schedule.ts");
  const slotDefinition = schedule.match(/APPOINTMENT_SLOT_STARTS = \[([\s\S]*?)\] as const/)?.[1] ?? "";
  const starts = [...slotDefinition.matchAll(/"(\d{2}:\d{2})"/g)].map((match) => match[1]);
  assert.deepEqual(starts, [
    "10:00", "10:30", "11:00", "11:30", "12:00", "12:30",
    "14:00", "14:30", "15:00", "15:30", "16:00",
  ]);
  assert.match(schedule, /APPOINTMENT_DAILY_CAPACITY = 40/);
  assert.match(schedule, /APPOINTMENT_SLOT_CAPACITY = 5/);
  assert.match(schedule, /APPOINTMENT_SLOT_DURATION_MINUTES = 30/);
});

test("holiday administration requires verified official notification metadata", () => {
  const holidays = read("src/app/api/admin/holidays/route.ts");
  const adminPage = read("src/app/admin/sessions/page.tsx");
  const adminUi = read("src/components/admin-workspaces.tsx");
  assert.match(holidays, /getAdminContext\("registrations:write"\)/);
  assert.match(holidays, /confirmedOfficial/);
  assert.match(holidays, /restricted_holiday/);
  assert.match(holidays, /body\.confirmedSource !== true/);
  assert.match(holidays, /admin_import_government_holidays/);
  assert.match(holidays, /date,holiday_name/);
  assert.match(adminPage, /HolidayCalendarWorkspace/);
  assert.match(adminUi, /Import official DPAR holiday calendar/);
  assert.match(adminUi, /local hospital closure/i);
});

# Sir C. V. Raman General Hospital website

Responsive Next.js/TypeScript website and operational portal foundation for Sir C. V. Raman General Hospital, Indiranagar, Bengaluru. The supplied hospital emblem and entrance image are in `public/images/`.

**This is a first working version, not an authorised production hospital service.** No Supabase project, hospital account, approved privacy/legal policy, appointment schedule, or DNS configuration was supplied. Booking is disabled by default in the database, and the website must not collect real patient records until the hospital approves the workflow and completes the setup below.

## Included in this version

- Responsive public website with the six requested navigation sections and the separate Yellow Fever booking portal.
- Yellow Fever registration is gated by separate acceptance of the current 29 terms and final consent. When enabled, online booking is available 24/7 for Monday/Wednesday/Friday appointment windows from 10:00 AM to 4:30 PM Asia/Kolkata, with a 1:00–2:00 PM lunch closure, up to 5 patients per 30-minute window and a hard limit of 40 patients per day. The calendar follows the current Asia/Kolkata date/month and uses admin-imported official holiday and local closure dates.
- Aadhaar numbers are encrypted with AES-256-GCM in the server before database storage; Aadhaar and address-proof PDFs are kept in private storage. Do not collect real Aadhaar or identity documents until the hospital's authorised privacy/legal officers approve the processing, key-management, retention and access controls.
- Accessible public privacy notice and optional, consent-gated visitor analytics. Raw IP addresses are not stored; the current version does not infer country, state, or city.
- Supabase schema and RLS policies for staff profiles, roles, pages, announcements, visitor events/daily aggregates, registrations, appointments, sessions, private documents, feedback, audit logs, site settings and rate limits.
- Server-side Supabase REST/Auth/Storage integration. The service-role key is only used in server-side modules and API routes.
- Registration token management, duplicate prevention, private document uploads, session capacity locking, cancellation/rescheduling, admin registration editing with optimistic record versions, and audit history.
- Admin routes for content/announcements, appointment sessions, registrations, analytics, feedback, audit history and restricted Excel reports.
- Super Admin-only administrator invitations, role permission management and site settings.
- Security headers, same-origin checks, rate limits, file type/signature checks, request validation, and automated project invariant tests.

## Local setup (Windows PowerShell)

Use Node.js 20.9 or newer (the current project scaffold was generated with Node 24).

```powershell
Set-Location "$HOME\Desktop\cvrg site testing"
npm ci
Copy-Item .env.example .env.local
```

Edit `.env.local`:

- Set `NEXT_PUBLIC_SITE_URL=http://localhost:3000` for local work.
- Add the Supabase project URL and public anon key from the Supabase project settings.
- Add a Supabase service-role key to `SUPABASE_SERVICE_ROLE_KEY`. This variable must remain server-only and must never be renamed with a `NEXT_PUBLIC_` prefix.
- Set independent random values of at least 32 characters for `BOOKING_TOKEN_SECRET`, `ANALYTICS_HASH_SALT`, and `RATE_LIMIT_SECRET`. Generate each separately:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Set `AADHAAR_ENCRYPTION_KEY` to a separate, randomly generated 32-byte key encoded as exactly 64 hexadecimal characters. Keep the key outside the database and back it up in an approved secrets manager; losing it makes stored Aadhaar numbers irrecoverable. For example:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Then start and verify the site:

```powershell
npm run dev
# In another terminal:
npm run lint
npm run typecheck
npm test
npm run build
```

The public site runs at `http://localhost:3000`. Staff sign-in is at `/admin/login`; it is unavailable until Supabase Auth and the initial Super Admin profile are provisioned.

VS Code run commands are configured in `.vscode/tasks.json`: start the website, run lint, type-check, tests, or create a production build.

For a double-clickable Windows local demo launcher, run `Start Server.cmd` from File Explorer (or use the Desktop shortcut if installed). It prepares ignored `.env.local` with machine-local random secrets, builds and runs the site in production mode bound to `127.0.0.1`, opens `http://127.0.0.1:3000` when ready, appends build/server output and restart notices to `logs/server.log`, and rebuilds/retries five seconds after the server exits. Local demo rate limits use an in-memory counter restricted to loopback requests; configured Supabase deployments continue using the database-backed limiter. It stops with a clear message if port 3000 is already in use or the build fails. Close it with `Ctrl+C` in the launcher window. If dependencies are missing, it runs `npm ci` before starting. This localhost demo is intended for this computer only; it is not a production-hardened server or a Windows service. Do not enter real patient information or upload real identity documents.

The admin login page can be displayed locally without Supabase. Offline demo login is available only when `LOCAL_DEMO_MODE=true` and you explicitly set your own `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` in the ignored `.env.local`; no default demo credentials are provided. Normal staff authentication requires a hospital-approved Supabase project and an authorised staff account.

## Supabase setup

1. Create a Supabase project in the hospital-approved region. Restrict project access to authorised maintainers and enable MFA for privileged accounts.
2. Apply the migrations in `supabase/migrations/` using the Supabase CLI (`supabase link` then `supabase db push`) or the SQL migration workflow approved by your team. This includes the Yellow Fever terms-consent migration, which adds consent metadata to registrations and requires complete consent in the booking RPC. The second migration intentionally does not create users or default credentials; provision the first Super Admin as described in step 4. If an earlier version of that seed migration was already applied, rotate or remove its default account before exposing the project.
3. Configure Auth email delivery, site URL and redirect allow-list. Disable public sign-ups; administrators must be invited by the Super Admin.
4. Create the first Super Admin Auth user through the trusted Supabase dashboard. Then, in SQL Editor, assign that exact verified account to the Super Admin role (replace the email):

   ```sql
   insert into public.profiles (id, display_name, role_id)
   select u.id, u.email, r.id
   from auth.users u
   cross join public.roles r
   where u.email = 'authorised-super-admin@example.org'
     and r.name = 'super_admin'
   on conflict (id) do update
     set role_id = excluded.role_id, updated_at = now();
   ```

5. In `/admin/sessions`, import each year's final Karnataka Government DPAR general holiday notification as CSV (`date,holiday_name`, ISO dates), including the exact notification reference. No proposed/unofficial calendar is preloaded. Add locally applicable hospital closures there. The system does not automatically classify restricted holidays as general holidays. Booking remains disabled until hospital management approves and a Super Admin enables it in `/super-admin`.
6. Confirm the private `vaccination-documents` bucket, database RLS policies and signed download permissions. The web form limits each PDF/JPEG/PNG to 1 MB. Add an approved malware-scanning workflow before real document collection.
7. Test the terms flow in a browser: verify registration redirects before acceptance; select 28 terms and confirm registration remains unavailable; accept the 29th term and verify the final declaration is still required. Test calendar weekdays, imported holiday closures, 30-minute window limits, the daily 40-booking limit, the lunch closure, full/cancelled windows, simultaneous final-slot bookings, duplicate passport/Aadhaar registration, Aadhaar encryption-key rotation/recovery, private PDF access, admin permissions, exports and retention in an isolated non-production project.

### Privacy, retention and analytics decisions

- The visitor analytics banner is opt-in. The application stores a keyed pseudonymous digest, event timestamp, page, device category, browser family and referring host. Raw IP addresses are not written to the database. IP geolocation is deliberately disabled; location fields stay empty until the hospital has approved a lawful, privacy-reviewed implementation.
- Analytics exports omit visitor digests and raw IPs. Registration exports omit passport data and documents. All report downloads are permission-checked and audited.
- The database migration defines `purge_retained_data()` for visitor and feedback records. The hospital must approve retention periods and schedule the function using a trusted Supabase scheduled job. The migration does not automatically delete registration/appointment records because retention requirements must be decided by the hospital.
- Define and test Supabase backups/PITR, private storage backup/recovery, incident response, data-subject request handling and access reviews before launch.
- Document scanning is not included. Do not upload real identity documents until all operational, privacy, security and retention approvals are complete.

## Vercel deployment and custom domain

1. Push this project to an access-controlled Git provider, then import it into Vercel. Set the project root to this folder.
2. Add the environment variables from `.env.example` in Vercel for Preview and Production as appropriate. Use production-only random secrets and the production Supabase project for Production. Never add service-role credentials to client variables or source control.
3. Deploy a Preview build first. Apply the migration to the intended Supabase environment, provision staff, and run the acceptance checklist before Production.
4. Add `www.sircvramangeneralhospital.org` in the Vercel project's Domains settings. Vercel will show the exact DNS records required for that project. Enter those exact records at the domain's DNS provider; do not copy guessed or generic values.
5. Verify the provider reports the domain as configured and that HTTPS works before announcing the site. No DNS or HTTPS status is claimed by this repository.

## Operational cautions

- The public content is starter copy. Hospital-authorised staff must verify identity, services, address, phone, clinical statements, fees, contact details, vaccination eligibility, appointment terms and all notices.
- Yellow Fever booking must be enabled only after the actual centre confirms capacity, session rules, required documents, fee/refund and cancellation policies, consent wording, Aadhaar collection authority, data retention and staff workflow. The admin must verify holiday CSVs against final official DPAR notifications.
- The application has not been independently security-audited or clinically/legal reviewed. Treat it as a tested development baseline, not a substitute for hospital governance or production acceptance testing.

import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/admin-forms";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { supabaseRequest } from "@/lib/supabase/rest";

type RegistrationSummary = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string;
  status: string;
  created_at: string;
};

export const metadata = { title: "Admin dashboard", robots: { index: false, follow: false } };

export default async function AdminPage() {
  const context = await getAdminContext();
  if (!context) redirect("/admin/login");
  const token = (await cookies()).get("cvrg_session")?.value;
  let registrations: RegistrationSummary[] = [];
  let loadError = "";
  if (token && (context.isSuperAdmin || context.permissions["registrations:read"])) {
    try {
      registrations = await supabaseRequest<RegistrationSummary[]>(
        "/rest/v1/vaccination_registrations?select=id,full_name,email,phone,status,created_at&order=created_at.desc&limit=8",
        { bearer: token },
      );
    } catch {
      loadError = "Registration records are unavailable. Check staff permissions and database setup.";
    }
  }
  const allowed = (permission: string) => context.isSuperAdmin || context.permissions[permission] === true;

  return (
    <main className="portal-page">
      <div className="portal-shell admin-shell">
        <div className="admin-header">
          <div>
            <span className="eyebrow">STAFF WORKSPACE · {context.roleName.toUpperCase()}</span>
            <h1>Hospital administration</h1>
            <p className="portal-intro">Signed in as {context.email}</p>
          </div>
          <LogoutButton />
        </div>
        <div className="admin-grid">
          {allowed("registrations:read") && <Link className="admin-card" href="/admin/registrations"><h2>Vaccination registrations</h2><p>Review bookings, appointments, status and record history.</p></Link>}
          {allowed("registrations:write") && <Link className="admin-card" href="/admin/sessions"><h2>Appointment management</h2><p>Review monthly bookings, session capacity, official holidays and hospital closure dates.</p></Link>}
          {allowed("analytics:read") && <Link className="admin-card" href="/admin/analytics"><h2>Visitor analytics</h2><p>Review privacy-minimised site events and daily totals.</p></Link>}
          {allowed("content:write") && <Link className="admin-card" href="/admin/content"><h2>Website content</h2><p>Edit published hospital pages and announcements.</p></Link>}
          {allowed("feedback:read") && <Link className="admin-card" href="/admin/feedback"><h2>Website feedback</h2><p>Review feedback and its status.</p></Link>}
          {allowed("audit:read") && <Link className="admin-card" href="/admin/audit"><h2>Audit log</h2><p>Review administrative changes and report exports.</p></Link>}
          {context.isSuperAdmin && <Link className="admin-card" href="/super-admin"><h2>Super Admin</h2><p>Manage staff accounts and hospital settings.</p></Link>}
        </div>
        {allowed("registrations:read") && (
          <section>
            <h2 className="admin-section-heading">Recent Yellow Fever registrations</h2>
            {loadError ? <p className="form-error" role="alert">{loadError}</p> : registrations.length === 0 ? (
              <p className="empty-state">No registrations to display yet.</p>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Reference</th><th>Name</th><th>Email</th><th>Phone</th><th>Status</th><th>Received</th></tr></thead>
                  <tbody>{registrations.map((record) => (
                    <tr key={record.id}>
                      <td><Link href="/admin/registrations">{record.id.slice(0, 8).toUpperCase()}</Link></td>
                      <td>{record.full_name}</td><td>{record.email ?? "—"}</td><td>{record.phone}</td>
                      <td>{record.status}</td><td>{new Date(record.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

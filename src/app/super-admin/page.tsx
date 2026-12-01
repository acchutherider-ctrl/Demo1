import Link from "next/link";
import { redirect } from "next/navigation";
import { InviteAdminForm, LogoutButton } from "@/components/admin-forms";
import { RolePermissionsWorkspace, SiteSettingsWorkspace, StaffRoleEditor } from "@/components/admin-workspaces";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { supabaseRequest } from "@/lib/supabase/rest";

export const metadata = { title: "Super Admin", robots: { index: false, follow: false } };

type RoleRecord = {
  id: string;
  name: string;
  permissions: Record<string, boolean>;
  is_super_admin: boolean;
};
type ProfileRecord = { id: string; display_name: string; role_id: string | null };
type SettingRecord = { key: string; value: Record<string, unknown> };

export default async function SuperAdminPage() {
  const context = await getAdminContext();
  if (!context) redirect("/admin/login");
  if (!context.isSuperAdmin) redirect("/admin");
  const token = (await cookies()).get("cvrg_session")?.value;
  let roles: RoleRecord[] = [];
  let profiles: ProfileRecord[] = [];
  let settings: SettingRecord[] = [];
  let loadError = "";
  if (token) {
    try {
      [roles, profiles, settings] = await Promise.all([
        supabaseRequest<RoleRecord[]>("/rest/v1/roles?select=id,name,permissions,is_super_admin&order=name.asc", { bearer: token }),
        supabaseRequest<ProfileRecord[]>("/rest/v1/profiles?select=id,display_name,role_id&order=created_at.desc&limit=100", { bearer: token }),
        supabaseRequest<SettingRecord[]>("/rest/v1/site_settings?select=key,value&order=key.asc", { serviceRole: true }),
      ]);
    } catch {
      loadError = "Some staff or settings data could not be loaded. Confirm the migration and Supabase project.";
    }
  }

  return (
    <main className="portal-page">
      <div className="portal-shell admin-shell">
        <Link className="back-link" href="/admin">← Admin dashboard</Link>
        <div className="admin-header">
          <div><span className="eyebrow">SUPER ADMIN ONLY</span><h1>Staff accounts & roles</h1><p className="portal-intro">Administrator account management is restricted to this panel.</p></div>
          <LogoutButton />
        </div>
        {loadError && <p className="form-error" role="alert">{loadError}</p>}
        <section>
          <h2 className="admin-section-heading">Invite an administrator</h2>
          <p className="portal-intro">The invitee must complete Supabase email verification. Do not share passwords by email.</p>
          <InviteAdminForm roles={roles} />
        </section>
        <section>
          <h2 className="admin-section-heading">Staff profiles</h2>
          {profiles.length ? <StaffRoleEditor profiles={profiles} roles={roles} /> : <p className="empty-state">No staff profiles are available. Confirm that the migration was applied.</p>}
        </section>
        <section>
          <h2 className="admin-section-heading">Role permissions</h2>
          <p className="portal-intro">Super Admin privileges cannot be changed here; use least-privilege permissions.</p>
          <RolePermissionsWorkspace roles={roles} />
        </section>
        <section>
          <h2 className="admin-section-heading">Website settings and retention</h2>
          <SiteSettingsWorkspace settings={settings} />
        </section>
        <p className="portal-footnote">Role permissions are configured in the database migration; verify role assignments and least privilege before launch.</p>
      </div>
    </main>
  );
}

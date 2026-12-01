import Link from "next/link";
import { redirect } from "next/navigation";
import { RegistrationsWorkspace } from "@/components/admin-workspaces";
import { getAdminContext } from "@/lib/authz";

export const metadata = { title: "Vaccination registrations", robots: { index: false, follow: false } };

export default async function RegistrationsPage() {
  const admin = await getAdminContext("registrations:read");
  if (!admin) redirect("/admin/login");
  return <main className="portal-page"><div className="portal-shell admin-shell">
    <Link className="back-link" href="/admin">← Admin dashboard</Link>
    <span className="eyebrow">AUTHORISED REGISTRATION STAFF</span>
    <h1 className="privacy-title">Yellow Fever registrations</h1>
    <p className="portal-intro">Edit only necessary information. Changes use record versions and are saved to the audit log. Passport numbers and documents are not shown in this list.</p>
    <RegistrationsWorkspace />
  </div></main>;
}

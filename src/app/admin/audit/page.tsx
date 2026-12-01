import Link from "next/link";
import { redirect } from "next/navigation";
import { AuditWorkspace } from "@/components/admin-workspaces";
import { getAdminContext } from "@/lib/authz";

export const metadata = { title: "Audit log", robots: { index: false, follow: false } };

export default async function AuditPage() {
  const admin = await getAdminContext("audit:read");
  if (!admin) redirect("/admin/login");
  return <main className="portal-page"><div className="portal-shell admin-shell">
    <Link className="back-link" href="/admin">← Admin dashboard</Link>
    <span className="eyebrow">ADMINISTRATIVE HISTORY</span>
    <h1 className="privacy-title">Audit log</h1>
    <p className="portal-intro">Sensitive details are restricted to authorised audit roles.</p>
    <AuditWorkspace />
  </div></main>;
}

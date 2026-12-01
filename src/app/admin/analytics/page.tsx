import Link from "next/link";
import { redirect } from "next/navigation";
import { AnalyticsWorkspace } from "@/components/admin-workspaces";
import { getAdminContext } from "@/lib/authz";

export const metadata = { title: "Visitor analytics", robots: { index: false, follow: false } };

export default async function AnalyticsPage() {
  const admin = await getAdminContext("analytics:read");
  if (!admin) redirect("/admin/login");
  return <main className="portal-page"><div className="portal-shell admin-shell">
    <Link className="back-link" href="/admin">← Admin dashboard</Link>
    <span className="eyebrow">PRIVACY-MINIMISED ANALYTICS</span>
    <h1 className="privacy-title">Website visitor events</h1>
    <p className="portal-intro">Data appears only after analytics consent. Approximate location is not an exact address. Corrections preserve original fields and are audited.</p>
    <AnalyticsWorkspace />
  </div></main>;
}

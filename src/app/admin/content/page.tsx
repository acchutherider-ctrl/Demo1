import Link from "next/link";
import { redirect } from "next/navigation";
import { ContentWorkspace } from "@/components/admin-workspaces";
import { getAdminContext } from "@/lib/authz";

export const metadata = { title: "Website content", robots: { index: false, follow: false } };

export default async function ContentPage() {
  const admin = await getAdminContext("content:write");
  if (!admin) redirect("/admin/login");
  return <main className="portal-page"><div className="portal-shell admin-shell">
    <Link className="back-link" href="/admin">← Admin dashboard</Link>
    <span className="eyebrow">CONTENT MANAGEMENT</span>
    <h1 className="privacy-title">Hospital pages</h1>
    <p className="portal-intro">Content changes are recorded for review. Avoid publishing unverified clinical, fee or schedule information.</p>
    <ContentWorkspace />
  </div></main>;
}

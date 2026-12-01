import Link from "next/link";
import { redirect } from "next/navigation";
import { FeedbackWorkspace } from "@/components/admin-workspaces";
import { getAdminContext } from "@/lib/authz";

export const metadata = { title: "Website feedback", robots: { index: false, follow: false } };

export default async function FeedbackPage() {
  const admin = await getAdminContext("feedback:read");
  if (!admin) redirect("/admin/login");
  return <main className="portal-page"><div className="portal-shell admin-shell">
    <Link className="back-link" href="/admin">← Admin dashboard</Link>
    <span className="eyebrow">PUBLIC WEBSITE FEEDBACK</span>
    <h1 className="privacy-title">Feedback inbox</h1>
    <p className="portal-intro">Feedback can include contact details; use only for its intended purpose.</p>
    <FeedbackWorkspace />
  </div></main>;
}

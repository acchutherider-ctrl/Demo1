import Link from "next/link";
import { redirect } from "next/navigation";
import { HolidayCalendarWorkspace, SessionsWorkspace } from "@/components/admin-workspaces";
import { getAdminContext } from "@/lib/authz";

export const metadata = { title: "Appointment scheduling", robots: { index: false, follow: false } };

export default async function SessionsPage() {
  const admin = await getAdminContext("registrations:write");
  if (!admin) redirect("/admin/login");
  return <main className="portal-page"><div className="portal-shell admin-shell">
    <Link className="back-link" href="/admin">← Admin dashboard</Link>
    <span className="eyebrow">APPOINTMENT SCHEDULING</span>
    <h1 className="privacy-title">Vaccination sessions</h1>
    <p className="portal-intro">Online booking is available 24/7 when enabled. The centre serves patients Monday, Wednesday and Friday from 10:00 AM to 4:30 PM, with lunch from 1:00 PM to 2:00 PM. Appointment windows are 30 minutes, with up to 5 patients per window and 40 per day. Official general holidays and hospital closure dates are blocked.</p>
    <SessionsWorkspace />
    <HolidayCalendarWorkspace />
  </div></main>;
}

import Link from "next/link";
import { AdminLoginForm } from "@/components/admin-forms";

export const metadata = {
  title: "Staff Sign In",
  robots: { index: false, follow: false },
};

export default function AdminLoginPage() {
  return (
    <main className="portal-page">
      <div className="portal-shell login-shell">
        <Link className="back-link" href="/">← Back to hospital website</Link>
        <span className="eyebrow">AUTHORISED STAFF ONLY</span>
        <h1 className="privacy-title">Hospital staff sign in</h1>
        <p className="portal-intro">Access is limited to accounts provisioned by the Super Admin.</p>
        <AdminLoginForm />
      </div>
    </main>
  );
}

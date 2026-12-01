import Link from "next/link";
import { FeedbackForm } from "@/components/vaccination-forms";
import { isSupabaseConfigured } from "@/lib/supabase/rest";

export const metadata = {
  title: "Website Feedback",
  description: "Send feedback about this hospital website.",
};

export default function FeedbackPage() {
  return (
    <main className="portal-page">
      <div className="portal-shell">
        <Link className="back-link" href="/">← Back to hospital website</Link>
        <span className="eyebrow">HELP US IMPROVE</span>
        <h1 className="privacy-title">Website feedback</h1>
        <p className="portal-intro">Do not include medical or emergency information in this form.</p>
        <FeedbackForm configured={isSupabaseConfigured()} />
      </div>
    </main>
  );
}

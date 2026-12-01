import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BookingForm } from "@/components/vaccination-forms";
import { isSupabaseConfigured } from "@/lib/supabase/rest";
import { hasCompleteTermsAcceptance, readTermsAcceptance, YELLOW_FEVER_TERMS_COOKIE } from "@/lib/terms-consent";

export const metadata = {
  title: "Yellow Fever Vaccination Registration",
  description: "Secure appointment registration portal for Sir C. V. Raman General Hospital.",
  robots: { index: false, follow: false },
};

export default async function VaccinationPage() {
  const cookieStore = await cookies();
  const acceptance = readTermsAcceptance(cookieStore.get(YELLOW_FEVER_TERMS_COOKIE)?.value);
  if (!hasCompleteTermsAcceptance(acceptance)) redirect("/vaccination/terms");

  const configured = isSupabaseConfigured();
  return (
    <main className="portal-page">
      <div className="portal-shell">
        <Link className="back-link" href="/">← Back to hospital website</Link>
        <div className="portal-heading">
          <Image src="/images/hospital-emblem.png" alt="Hospital emblem" width={68} height={68} priority />
          <div>
            <span className="eyebrow">INTERNATIONAL VACCINATION CENTRE</span>
            <h1>Yellow Fever Vaccination</h1>
            <p>Registration and appointment portal</p>
          </div>
        </div>
        <div className="portal-warning">
          <strong>Important:</strong> Confirm eligibility, appointment availability,
          required documents and fees with hospital staff before travelling.
          The website itself is not a medical advice service.
        </div>
        <h2 className="portal-subheading">Register for an appointment</h2>
        <p className="portal-intro">
          Provide the requested booking information. Aadhaar numbers are encrypted
          before storage, and uploaded identity and address-proof documents are kept
          in private storage for authorised staff. When booking is enabled, online
          registrations can be submitted 24/7 for 30-minute appointment windows
          between 10:00 AM and 4:30 PM, Monday, Wednesday and Friday. The centre
          is closed for lunch from 1:00 PM to 2:00 PM.
        </p>
        <BookingForm configured={configured} />
        <p className="portal-footnote">
          By continuing you acknowledge the <Link href="/privacy">privacy notice</Link>.
          Booking may be unavailable while this portal is being configured.
        </p>
      </div>
    </main>
  );
}

import Link from "next/link";

export const metadata = {
  title: "Privacy Notice",
  description: "Privacy information for the Sir C. V. Raman General Hospital website.",
};

export default function PrivacyPage() {
  return (
    <main className="portal-page">
      <article className="portal-shell privacy-copy">
        <Link className="back-link" href="/">← Back to hospital website</Link>
        <span className="eyebrow">PRIVACY & DATA USE</span>
        <h1 className="privacy-title">Privacy notice</h1>
        <p>
          This notice describes the intended data handling for this website.
          The hospital must have its authorised privacy officer review and
          approve it, including retention periods, lawful basis and contact
          details, before the site is used for real registrations.
        </p>
        <h2>Yellow Fever registration</h2>
        <p>
          Appointment registration may process your name, contact details,
          passport number for duplicate prevention, Aadhaar number, selected
          appointment and identity/address-proof documents you upload. The
          passport number is transformed into a one-way keyed digest, and the
          Aadhaar number is encrypted before storage. Documents are kept in
          private storage and should only be accessed by authorised staff.
          Do not upload medical records or unrelated documents.
        </p>
        <h2>Analytics and visitor choices</h2>
        <p>
          Optional analytics runs only after you choose “Allow analytics”.
          The site records page, timestamp, a pseudonymous visitor digest,
          device category, browser family and referring site. It does not store
          raw IP addresses or claim that network information identifies an
          exact address. Country, state and city are not inferred by default.
          You may decline analytics without affecting site use or registration.
        </p>
        <h2>Security and retention</h2>
        <p>
          Administrative access is role-restricted. Sensitive records, private
          uploads and data exports require authorised access. Hospital staff
          must set and enforce a documented retention schedule, backups,
          incident response and data-subject request process before launch.
        </p>
        <h2>Contact</h2>
        <p>
          Privacy contact details will be published after the hospital
          designates an authorised privacy contact. For now, do not submit
          information that is not necessary for the requested service.
        </p>
      </article>
    </main>
  );
}

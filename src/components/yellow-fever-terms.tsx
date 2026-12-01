"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { TermsAcceptance } from "@/lib/terms-consent";
import type { ReactNode } from "react";

type Term = {
  number: number;
  content: ReactNode;
};

const terms: Term[] = [
  { number: 1, content: "Attend during your selected 30-minute appointment window. Centre service hours are 10:00 AM to 4:30 PM, Monday, Wednesday and Friday, with lunch from 1:00 PM to 2:00 PM." },
  { number: 2, content: "Vaccination will be carried out based on a token system on a first-come, first-served basis. Kindly collect your token and wait for your turn for vaccination." },
  { number: 3, content: "Kindly enter all details correctly as they appear in your current passport. If you enter any details incorrectly, inform the center when you come for vaccination." },
  { number: 4, content: "Bring your own pen (blue or black ballpoint pen only)." },
  { number: 5, content: "Children must be accompanied by their parents and bring their previous vaccination details." },
  { number: 6, content: "The fee once paid shall not be refunded. Re-registration is required if you are absent on the scheduled day." },
  { number: 7, content: "Bring your original passport and a copy of your appointment." },
  { number: 8, content: "Have breakfast before coming. Do not take the vaccine on an empty stomach." },
  { number: 9, content: "Wear loose clothing with short sleeves." },
  { number: 10, content: "Yellow fever vaccination is valid for a lifetime. Revaccination is not required after 10 years. For lifetime card renewal, visit on Tuesdays or Thursdays." },
  { number: 11, content: "If you have received any other vaccine within the last four weeks, register only after four weeks." },
  { number: 12, content: "Bring and inform the center about your medical records and history, including prescriptions from the last three months." },
  { number: 13, content: "Pregnancy should be postponed to a minimum of three months after vaccination." },
  { number: 14, content: "Send queries to the vaccination center at cvrghkaryfvcenter@gmail.com." },
  { number: 15, content: "Photography and videography are strictly prohibited inside the vaccination hall." },
  { number: 16, content: "You have an allergy to eggs, chicken proteins, or gelatin." },
  { number: 17, content: "You are pregnant." },
  { number: 18, content: "You are a lactating mother with a baby under 6 months old." },
  { number: 19, content: "The child is younger than 9 months." },
  { number: 20, content: "You have a fever or cold. Defer registration/vaccination for at least one week and seek advice from the vaccination center." },
  { number: 21, content: "Vaccination is provided to registered passengers on a first-come, first-served basis, subject to vaccine availability. Walk-ins will also be accommodated, subject to vaccine availability." },
  { number: 22, content: "A token system may be followed." },
  { number: 23, content: "The passport must be checked at registration, and instructions must be read before proceeding." },
  { number: 24, content: "Bring your passport and the vaccination fee of ₹500." },
  { number: 25, content: "Wait in the designated area. Vaccination is carried out in batches of 10." },
  { number: 26, content: <>Read about the possible side effects and adverse reactions. <a className="terms-adverse-reactions-link" href="#adverse-reactions">View adverse reactions</a></> },
  { number: 27, content: "Informed consent must be provided." },
  { number: 28, content: "Registration entries are filled in using the passport, and a receipt is issued after payment." },
  { number: 29, content: "Complete the entries in the Government of India Yellow Fever Card before vaccination." },
];

type Props = {
  initialAcceptance: TermsAcceptance;
};

export function YellowFeverTerms({ initialAcceptance }: Props) {
  const router = useRouter();
  const [acceptedTerms, setAcceptedTerms] = useState(initialAcceptance.acceptedTerms);
  const [declarationAccepted, setDeclarationAccepted] = useState(initialAcceptance.declarationAccepted);
  const [updating, setUpdating] = useState(false);
  const [message, setMessage] = useState("");
  const acceptedCount = acceptedTerms.length;
  const complete = acceptedCount === 29 &&
    acceptedTerms.every((term, index) => term === index + 1) &&
    declarationAccepted;

  async function saveAcceptance(change: { termNumber: number; accepted: boolean } | { declarationAccepted: boolean }) {
    setUpdating(true);
    setMessage("");
    try {
      const response = await fetch("/api/vaccination/terms/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const result = await response.json() as {
        acceptedTerms?: number[];
        declarationAccepted?: boolean;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error ?? "We could not save your acceptance.");
      setAcceptedTerms(result.acceptedTerms ?? []);
      setDeclarationAccepted(result.declarationAccepted === true);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "We could not save your acceptance. Please try again.");
    } finally {
      setUpdating(false);
    }
  }

  function onTermChange(number: number, checked: boolean) {
    const updated = checked
      ? [...acceptedTerms, number].sort((a, b) => a - b)
      : acceptedTerms.filter((term) => term !== number);
    setAcceptedTerms(updated);
    setDeclarationAccepted(false);
    void saveAcceptance({ termNumber: number, accepted: checked });
  }

  function onDeclarationChange(checked: boolean) {
    setDeclarationAccepted(checked);
    void saveAcceptance({ declarationAccepted: checked });
  }

  return (
    <main className="portal-page">
      <div className="portal-shell terms-shell">
        <Link className="back-link" href="/">← Back to hospital website</Link>
        <header className="terms-heading">
          <span className="eyebrow">INTERNATIONAL VACCINATION CENTRE</span>
          <h1>YELLOW FEVER VACCINATION – TERMS AND CONDITIONS</h1>
          <p>Read each item carefully. You must individually accept all 29 terms and the final consent declaration to continue.</p>
        </header>

        <section className="terms-progress" aria-label="Terms acceptance progress">
          <div className="terms-progress-copy">
            <strong aria-live="polite">Terms accepted: {acceptedCount}/29</strong>
            <span>{declarationAccepted ? "Final consent recorded" : "Each term requires a separate selection"}</span>
          </div>
          <progress value={acceptedCount} max={29} aria-label={`${acceptedCount} of 29 terms accepted`} />
        </section>

        <div className="terms-toolbar">
          <button className="button button-outline" type="button" onClick={() => window.print()}>Print Terms</button>
        </div>

        <section className="terms-group" aria-labelledby="general-terms-heading">
          <h2 id="general-terms-heading">General Instructions</h2>
          <div className="terms-list">
            {terms.slice(0, 15).map((term) => (
              <label className="term-row" key={term.number}>
                <span className="term-number">{term.number}</span>
                <input
                  type="checkbox"
                  checked={acceptedTerms.includes(term.number)}
                  disabled={updating}
                  onChange={(event) => onTermChange(term.number, event.currentTarget.checked)}
                  aria-label={`Accept term ${term.number}`}
                />
                <span className="term-copy">{term.content}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="terms-group terms-warning-group" aria-labelledby="warning-terms-heading">
          <h2 id="warning-terms-heading"><span aria-hidden="true">⚠</span> MEDICAL GUIDANCE</h2>
          <p className="terms-warning-intro">If any of the following apply to you, contact the vaccination center for medical guidance when you come for your vaccination.</p>
          <div className="terms-list">
            {terms.slice(15, 20).map((term) => (
              <label className="term-row" key={term.number}>
                <span className="term-number">{term.number}</span>
                <input
                  type="checkbox"
                  checked={acceptedTerms.includes(term.number)}
                  disabled={updating}
                  onChange={(event) => onTermChange(term.number, event.currentTarget.checked)}
                  aria-label={`Accept term ${term.number}`}
                />
                <span className="term-copy">{term.content}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="terms-group" aria-labelledby="no-appointment-heading">
          <h2 id="no-appointment-heading">FOR PERSONS WITHOUT AN ONLINE APPOINTMENT</h2>
          <div className="terms-list">
            {terms.slice(20).map((term) => (
              <label className="term-row" key={term.number}>
                <span className="term-number">{term.number}</span>
                <input
                  type="checkbox"
                  checked={acceptedTerms.includes(term.number)}
                  disabled={updating}
                  onChange={(event) => onTermChange(term.number, event.currentTarget.checked)}
                  aria-label={`Accept term ${term.number}`}
                />
                <span className="term-copy">{term.content}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="terms-adverse-reactions" id="adverse-reactions" aria-labelledby="adverse-reactions-heading">
          <h2 id="adverse-reactions-heading">Adverse Reactions</h2>
          <p>Occasionally, local and/or generalized adverse reactions may occur after vaccination.</p>
          <ul>
            <li>
              <strong>Local reactions</strong>
              <ul>
                <li>Redness and swelling, no more than 2.5 cm in diameter, may appear within 12–24 hours and usually disappear within 2–3 days after the injection.</li>
                <li>In extremely rare cases, gelosis of the cellular tissue, accompanied by itching and enlarged lymph nodes, may occur.</li>
              </ul>
            </li>
            <li>
              <strong>Generalized adverse reactions</strong>
              <ul>
                <li>A body temperature of up to 38.5°C, malaise, dizziness, headache, and chills may occur 4–10 days after vaccination.</li>
                <li>These general reactions usually last no longer than three days.</li>
              </ul>
            </li>
          </ul>
        </section>

        <section className="terms-final-consent" aria-labelledby="final-consent-heading">
          <h2 id="final-consent-heading">Final Consent Declaration</h2>
          <p className="terms-declaration">
            I HAVE READ AND UNDERSTOOD ALL 29 TERMS AND CONDITIONS. I CONFIRM THAT THE INFORMATION I PROVIDE IS ACCURATE AND I CONSENT TO PROCEED TO THE YELLOW FEVER VACCINATION REGISTRATION PROCESS.
          </p>
          <p className="terms-declaration">
            I HAVE READ, UNDERSTOOD AND AGREE TO ALL THE ABOVE TERMS AND CONDITIONS. I GIVE CONSENT FOR VACCINATION.
          </p>
          <label className="term-row terms-declaration-checkbox">
            <input
              type="checkbox"
              checked={declarationAccepted}
              disabled={updating || acceptedCount !== 29}
              onChange={(event) => onDeclarationChange(event.currentTarget.checked)}
              aria-label="I give consent for vaccination"
            />
            <strong>I GIVE CONSENT FOR VACCINATION</strong>
          </label>
          <p className="terms-vaccination-note">Proceeding to registration is not the same as receiving a vaccine. Final vaccination eligibility and informed consent must be confirmed by authorized vaccination-center staff.</p>
        </section>

        {message && <p className="form-error" role="alert">{message}</p>}
        {!complete && (
          <p className="terms-validation" role="status">
            To continue, accept every term individually ({acceptedCount}/29 accepted) and check the final consent declaration.
          </p>
        )}
        <div className="terms-actions">
          <Link className="button button-outline" href="/">Back</Link>
          <button className="button button-primary" type="button" disabled={!complete || updating} onClick={() => router.push("/vaccination")}>
            Proceed to Yellow Fever Registration
          </button>
        </div>
      </div>
    </main>
  );
}

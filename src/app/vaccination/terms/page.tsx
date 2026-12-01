import type { Metadata } from "next";
import { cookies } from "next/headers";
import { YellowFeverTerms } from "@/components/yellow-fever-terms";
import { readTermsAcceptance, YELLOW_FEVER_TERMS_COOKIE } from "@/lib/terms-consent";

export const metadata: Metadata = {
  title: "Yellow Fever Vaccination Terms and Conditions",
  description: "Review and individually accept the Yellow Fever Vaccination terms before registration.",
  robots: { index: false, follow: false },
};

export default async function YellowFeverTermsPage() {
  const cookieStore = await cookies();
  const initialAcceptance = readTermsAcceptance(cookieStore.get(YELLOW_FEVER_TERMS_COOKIE)?.value);
  return <YellowFeverTerms initialAcceptance={initialAcceptance} />;
}

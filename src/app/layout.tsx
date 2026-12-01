import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AnalyticsConsent } from "@/components/analytics-consent";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: {
    default: "Sir C. V. Raman General Hospital | Indiranagar, Bengaluru",
    template: "%s | Sir C. V. Raman General Hospital",
  },
  description:
    "Hospital information and patient services for Sir C. V. Raman General Hospital, Indiranagar, Bengaluru.",
  applicationName: "Sir C. V. Raman General Hospital",
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: "Sir C. V. Raman General Hospital",
    title: "Sir C. V. Raman General Hospital",
    description: "Hospital information and patient services in Indiranagar, Bengaluru.",
    images: ["/images/hospital-entrance.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en-IN">
      <body>
        {children}
        <AnalyticsConsent />
      </body>
    </html>
  );
}

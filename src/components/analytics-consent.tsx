"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const consentKey = "cvrg_analytics_consent";
const visitorKey = "cvrg_visitor_id";

function recordPageView(path: string) {
  document.cookie = `${consentKey}=accepted; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  let visitorId = window.localStorage.getItem(visitorKey);
  if (!visitorId) {
    visitorId = window.crypto.randomUUID();
    window.localStorage.setItem(visitorKey, visitorId);
  }
  void fetch("/api/analytics/event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, visitorId }),
    keepalive: true,
  }).catch(() => undefined);
}

export function PrivacyChoicesButton() {
  return (
    <button
      className="privacy-choice-button"
      type="button"
      onClick={() => window.dispatchEvent(new Event("cvrg:privacy-preferences"))}
    >
      Manage analytics choice
    </button>
  );
}

export function AnalyticsConsent() {
  const [visible, setVisible] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    let timer: number | undefined;
    const showPreferences = () => setVisible(true);
    window.addEventListener("cvrg:privacy-preferences", showPreferences);
    const stored = window.localStorage.getItem(consentKey);
    if (!stored) {
      timer = window.setTimeout(() => setVisible(true), 0);
      return () => {
        window.clearTimeout(timer);
        window.removeEventListener("cvrg:privacy-preferences", showPreferences);
      };
    }
    if (stored === "accepted") {
      recordPageView(pathname);
    }
    return () => window.removeEventListener("cvrg:privacy-preferences", showPreferences);
  }, [pathname]);

  function chooseConsent(accepted: boolean) {
    window.localStorage.setItem(consentKey, accepted ? "accepted" : "declined");
    if (!accepted) {
      document.cookie = `${consentKey}=; Path=/; Max-Age=0; SameSite=Lax`;
      window.localStorage.removeItem(visitorKey);
    } else {
      recordPageView(pathname);
    }
    setVisible(false);
  }

  if (!visible) return null;
  return (
    <aside className="consent-banner" aria-label="Website analytics choices">
      <div>
        <strong>Privacy choices</strong>
        <p>
          With your permission, we record page visits and limited device
          information to improve this site. We do not store raw IP addresses or
          infer your exact location. Read the <a href="/privacy">privacy notice</a>.
        </p>
      </div>
      <div className="consent-actions">
        <button type="button" className="consent-decline" onClick={() => chooseConsent(false)}>Decline</button>
        <button type="button" className="consent-accept" onClick={() => chooseConsent(true)}>Allow analytics</button>
      </div>
    </aside>
  );
}

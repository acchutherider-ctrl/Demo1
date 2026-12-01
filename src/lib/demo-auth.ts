import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

// ────────────────────────────────────────────────────────────
// Demo-mode authentication helpers
//
// When LOCAL_DEMO_MODE=true and Supabase is NOT configured,
// admin login is verified against the env-var credentials
// (SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD) and a
// HMAC-signed session token is issued instead of a real JWT.
//
// This is intended strictly for local / offline demos and
// MUST NOT be used in production.
// ────────────────────────────────────────────────────────────

export function isDemoMode(): boolean {
  return process.env.LOCAL_DEMO_MODE === "true";
}

/** Return configured demo credentials, or null when none have been set. */
function getDemoCredentials(): { email: string; password: string } | null {
  const configuredEmail = process.env.SUPER_ADMIN_EMAIL;
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (!configuredEmail?.trim() || !password) return null;

  const email = configuredEmail.trim().toLowerCase();
  return { email, password };
}

/** The secret used to sign and verify demo session tokens. */
function signingSecret(): string {
  // Reuse RATE_LIMIT_SECRET (always present in .env.local)
  const secret = process.env.RATE_LIMIT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("RATE_LIMIT_SECRET must be at least 32 characters.");
  }
  return secret;
}

/**
 * Check whether the supplied email + password match the demo
 * super-admin credentials.  Returns `true` only on exact match.
 */
export function verifyDemoCredentials(email: string, password: string): boolean {
  const creds = getDemoCredentials();
  return creds !== null && email === creds.email && password === creds.password;
}

/**
 * Create a signed demo session token.
 *
 * Format: `demo.<payload-base64url>.<signature-hex>`
 *
 * The payload is a JSON object `{ email, role, iat, exp }`.
 */
export function createDemoToken(email: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    email,
    role: "super_admin",
    iat: now,
    exp: now + 3600, // 1 hour
  });
  const payloadB64 = Buffer.from(payload).toString("base64url");
  const signature = createHmac("sha256", signingSecret())
    .update(payloadB64)
    .digest("hex");
  return `demo.${payloadB64}.${signature}`;
}

type DemoTokenPayload = {
  email: string;
  role: string;
  iat: number;
  exp: number;
};

/**
 * Verify a demo session token and return its payload, or `null`
 * if the token is invalid, expired, or tampered with.
 */
export function verifyDemoToken(token: string): DemoTokenPayload | null {
  if (!token.startsWith("demo.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [, payloadB64, sig] = parts;

  // Verify signature
  const expected = createHmac("sha256", signingSecret())
    .update(payloadB64)
    .digest("hex");
  if (
    sig.length !== expected.length ||
    !timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"))
  ) {
    return null;
  }

  try {
    const payload: DemoTokenPayload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString(),
    );
    if (typeof payload.exp === "number" && payload.exp < Math.floor(Date.now() / 1000)) {
      return null; // expired
    }
    return payload;
  } catch {
    return null;
  }
}

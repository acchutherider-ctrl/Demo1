import "server-only";

import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { supabaseRequest } from "@/lib/supabase/rest";

export class RequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "RequestError";
  }
}

type LocalRateLimitWindow = { count: number; expiresAt: number };
const localRateLimitWindows = new Map<string, LocalRateLimitWindow>();

export async function requireSameOrigin(): Promise<void> {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL;

  if (!origin || !host) {
    throw new RequestError("The request origin could not be verified.", 403);
  }
  const originHost = new URL(origin).host;
  const allowedHosts = new Set([host]);
  if (configuredOrigin) allowedHosts.add(new URL(configuredOrigin).host);
  if (!allowedHosts.has(originHost)) {
    throw new RequestError("Cross-origin requests are not allowed.", 403);
  }
}

export async function enforceRateLimit(
  scope: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for");
  const remoteAddress = forwarded?.split(",")[0]?.trim() ?? "unknown";
  const salt = process.env.RATE_LIMIT_SECRET;
  if (!salt || salt.length < 32) {
    throw new RequestError("Rate limiting is not configured. Please try again later.", 503);
  }

  const key = createHmac("sha256", salt)
    .update(`${scope}:${remoteAddress}`)
    .digest("hex");
  if (process.env.LOCAL_DEMO_MODE === "true") {
    const host = (requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "")
      .replace(/:\d+$/, "")
      .toLowerCase();
    if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(host)) {
      throw new RequestError("Local demo security is only available on this computer.", 403);
    }

    const now = Date.now();
    const current = localRateLimitWindows.get(key);
    if (!current || current.expiresAt <= now) {
      if (localRateLimitWindows.size >= 10000) {
        for (const [windowKey, window] of localRateLimitWindows) {
          if (window.expiresAt <= now) localRateLimitWindows.delete(windowKey);
        }
      }
      localRateLimitWindows.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return;
    }
    if (current.count >= limit) {
      throw new RequestError("Too many requests. Please wait and try again.", 429);
    }
    current.count += 1;
    return;
  }

  let allowed: boolean;
  try {
    allowed = await supabaseRequest<boolean>("/rest/v1/rpc/consume_rate_limit", {
      method: "POST",
      serviceRole: true,
      body: JSON.stringify({
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      }),
    });
  } catch {
    throw new RequestError("Request protection is temporarily unavailable.", 503);
  }
  if (allowed !== true) throw new RequestError("Too many requests. Please wait and try again.", 429);
}

export function hashSensitiveValue(value: string, envName: string): string {
  const secret = process.env[envName];
  if (!secret || secret.length < 32) {
    throw new RequestError("A required security setting is not configured.", 503);
  }
  return createHmac("sha256", secret)
    .update(value.trim().toLocaleUpperCase("en-US"))
    .digest("hex");
}

export function encryptAadhaarNumber(value: string): string {
  const configuredKey = process.env.AADHAAR_ENCRYPTION_KEY;
  if (!configuredKey || !/^[\da-f]{64}$/i.test(configuredKey)) {
    throw new RequestError("Aadhaar encryption is not configured. Please try again later.", 503);
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(configuredKey, "hex"), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function createManageToken(): string {
  return randomBytes(32).toString("base64url");
}

export function secureTokenHash(token: string): string {
  const secret = process.env.BOOKING_TOKEN_SECRET;
  if (!secret || secret.length < 32) {
    throw new RequestError("A required security setting is not configured.", 503);
  }
  return createHmac("sha256", secret).update(token).digest("hex");
}

export function getClientAddressDigest(address: string): string {
  const salt = process.env.ANALYTICS_HASH_SALT;
  if (!salt || salt.length < 32) {
    throw new RequestError("Analytics privacy settings are not configured.", 503);
  }
  return createHmac("sha256", salt).update(address).digest("hex");
}

export function getClientIpFromHeaders(requestHeaders: Headers): string | null {
  const forwarded = requestHeaders.get("x-forwarded-for");
  const address = forwarded?.split(",")[0]?.trim();
  return address && address.length <= 64 ? address : null;
}

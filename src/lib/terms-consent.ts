import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { RequestError } from "@/lib/security";

export const YELLOW_FEVER_TERMS_VERSION = "yellow-fever-terms-v4";
export const YELLOW_FEVER_TERMS_COUNT = 29;
export const YELLOW_FEVER_TERMS_COOKIE = "yellow_fever_terms_acceptance";

export type TermsAcceptance = {
  acceptedTerms: number[];
  declarationAccepted: boolean;
  consentAcceptedAt: number | null;
  updatedAt: number;
};

const emptyAcceptance = (): TermsAcceptance => ({
  acceptedTerms: [],
  declarationAccepted: false,
  consentAcceptedAt: null,
  updatedAt: 0,
});

function signingSecret(): string {
  const secret = process.env.BOOKING_TOKEN_SECRET;
  if (!secret || secret.length < 32) {
    throw new RequestError("A required security setting is not configured.", 503);
  }
  return secret;
}

function signature(payload: string): Buffer {
  return createHmac("sha256", signingSecret()).update(payload).digest();
}

export function encodeTermsAcceptance(state: TermsAcceptance): string {
  const payload = Buffer.from(JSON.stringify({
    version: YELLOW_FEVER_TERMS_VERSION,
    ...state,
  })).toString("base64url");
  return `${payload}.${signature(payload).toString("base64url")}`;
}

export function readTermsAcceptance(token: string | undefined, now = Date.now()): TermsAcceptance {
  if (!token) return emptyAcceptance();
  try {
    const [payload, encodedSignature, ...extra] = token.split(".");
    if (!payload || !encodedSignature || extra.length > 0) return emptyAcceptance();
    const actualSignature = Buffer.from(encodedSignature, "base64url");
    const expectedSignature = signature(payload);
    if (actualSignature.length !== expectedSignature.length || !timingSafeEqual(actualSignature, expectedSignature)) {
      return emptyAcceptance();
    }

    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return emptyAcceptance();
    const value = parsed as Record<string, unknown>;
    const acceptedTerms = value.acceptedTerms;
    if (
      value.version !== YELLOW_FEVER_TERMS_VERSION ||
      !Array.isArray(acceptedTerms) ||
      acceptedTerms.some((term) => !Number.isInteger(term) || Number(term) < 1 || Number(term) > YELLOW_FEVER_TERMS_COUNT) ||
      new Set(acceptedTerms).size !== acceptedTerms.length ||
      typeof value.declarationAccepted !== "boolean" ||
      typeof value.updatedAt !== "number" ||
      value.updatedAt > now + 60_000 ||
      value.updatedAt < now - 4 * 60 * 60 * 1000 ||
      (value.consentAcceptedAt !== null && typeof value.consentAcceptedAt !== "number") ||
      (value.declarationAccepted !== (typeof value.consentAcceptedAt === "number"))
    ) {
      return emptyAcceptance();
    }
    return {
      acceptedTerms: acceptedTerms as number[],
      declarationAccepted: value.declarationAccepted,
      consentAcceptedAt: typeof value.consentAcceptedAt === "number" ? value.consentAcceptedAt : null,
      updatedAt: value.updatedAt,
    };
  } catch {
    return emptyAcceptance();
  }
}

export function hasCompleteTermsAcceptance(state: TermsAcceptance): boolean {
  return state.acceptedTerms.length === YELLOW_FEVER_TERMS_COUNT &&
    state.acceptedTerms.every((term, index) => term === index + 1) &&
    state.declarationAccepted &&
    state.consentAcceptedAt !== null;
}

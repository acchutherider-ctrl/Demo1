import { NextRequest, NextResponse } from "next/server";
import { requireSameOrigin, RequestError } from "@/lib/security";
import {
  encodeTermsAcceptance,
  readTermsAcceptance,
  TermsAcceptance,
  YELLOW_FEVER_TERMS_COOKIE,
  YELLOW_FEVER_TERMS_COUNT,
} from "@/lib/terms-consent";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await requireSameOrigin();
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Send a valid terms acceptance update." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Update one acceptance at a time." }, { status: 400 });
    }

    const input = body as Record<string, unknown>;
    const keys = Object.keys(input);
    const previous = readTermsAcceptance(request.cookies.get(YELLOW_FEVER_TERMS_COOKIE)?.value);
    const now = Date.now();
    let updated: TermsAcceptance;

    if (
      keys.length === 2 &&
      keys.includes("termNumber") &&
      keys.includes("accepted") &&
      Number.isInteger(input.termNumber) &&
      Number(input.termNumber) >= 1 &&
      Number(input.termNumber) <= YELLOW_FEVER_TERMS_COUNT &&
      typeof input.accepted === "boolean"
    ) {
      const accepted = new Set(previous.acceptedTerms);
      if (input.accepted) accepted.add(Number(input.termNumber));
      else accepted.delete(Number(input.termNumber));
      updated = {
        acceptedTerms: [...accepted].sort((a, b) => a - b),
        declarationAccepted: false,
        consentAcceptedAt: null,
        updatedAt: now,
      };
    } else if (keys.length === 1 && keys[0] === "declarationAccepted" && typeof input.declarationAccepted === "boolean") {
      const termsComplete = previous.acceptedTerms.length === YELLOW_FEVER_TERMS_COUNT &&
        previous.acceptedTerms.every((term, index) => term === index + 1);
      if (input.declarationAccepted && !termsComplete) {
        return NextResponse.json({ error: "Accept each of the 29 terms before giving the final consent." }, { status: 400 });
      }
      updated = {
        ...previous,
        declarationAccepted: input.declarationAccepted,
        consentAcceptedAt: input.declarationAccepted ? now : null,
        updatedAt: now,
      };
    } else {
      return NextResponse.json({ error: "Update one valid term or declaration at a time." }, { status: 400 });
    }

    const response = NextResponse.json({
      acceptedTerms: updated.acceptedTerms,
      declarationAccepted: updated.declarationAccepted,
    }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(YELLOW_FEVER_TERMS_COOKIE, encodeTermsAcceptance(updated), {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 4 * 60 * 60,
    });
    return response;
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "We could not save your terms acceptance. Please try again." }, { status: 503 });
  }
}

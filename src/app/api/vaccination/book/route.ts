import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { bookingSchema } from "@/lib/schemas";
import {
  createManageToken,
  encryptAadhaarNumber,
  enforceRateLimit,
  hashSensitiveValue,
  requireSameOrigin,
  RequestError,
  secureTokenHash,
} from "@/lib/security";
import {
  getSupabaseCredentials,
  isSupabaseConfigured,
  supabaseRequest,
  supabaseStoragePath,
} from "@/lib/supabase/rest";
import {
  hasCompleteTermsAcceptance,
  readTermsAcceptance,
  YELLOW_FEVER_TERMS_COOKIE,
  YELLOW_FEVER_TERMS_COUNT,
  YELLOW_FEVER_TERMS_VERSION,
} from "@/lib/terms-consent";

export const runtime = "nodejs";
export const maxDuration = 30;

const bucket = "vaccination-documents";
const maxFileSize = 1 * 1024 * 1024;
const allowedTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);

async function matchesFileSignature(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (file.type === "application/pdf") {
    return new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
  }
  if (file.type === "image/png") {
    return bytes.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10";
  }
  return file.type === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
}

export async function POST(request: NextRequest) {
  const uploadedPaths: string[] = [];
  try {
    await requireSameOrigin();
    const termsAcceptance = readTermsAcceptance(request.cookies.get(YELLOW_FEVER_TERMS_COOKIE)?.value);
    if (!hasCompleteTermsAcceptance(termsAcceptance) || termsAcceptance.consentAcceptedAt === null) {
      return NextResponse.json({ error: "Accept all 29 terms and the final consent declaration before registering." }, { status: 403 });
    }
    await enforceRateLimit("vaccination-booking", 5, 3600);
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: "Online registration is not configured yet." }, { status: 503 });
    }
    const requestLength = Number(request.headers.get("content-length") ?? 0);
    if (requestLength > 6 * 1024 * 1024) {
      return NextResponse.json({ error: "The complete request must not exceed 6 MB." }, { status: 413 });
    }

    const formData = await request.formData();
    const files = formData.getAll("documents").filter((item): item is File => item instanceof File && item.size > 0);
    const aadhaarDocument = formData.get("aadhaarDocument");
    const parsed = bookingSchema.safeParse({
      fullName: formData.get("fullName"),
      email: formData.get("email") || "",
      phone: formData.get("phone"),
      passportNumber: formData.get("passportNumber"),
      aadhaarNumber: formData.get("aadhaarNumber"),
      sessionId: formData.get("sessionId"),
      privacyConsent: formData.get("privacyConsent") === "on",
      bookingTermsConsent: formData.get("bookingTermsConsent") === "on",
    });
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the form details." }, { status: 400 });
    }
    if (!(aadhaarDocument instanceof File) || aadhaarDocument.size === 0) {
      return NextResponse.json({ error: "Upload an Aadhaar card copy in PDF format." }, { status: 400 });
    }
    if (aadhaarDocument.type !== "application/pdf" || aadhaarDocument.size > maxFileSize) {
      return NextResponse.json({ error: "The Aadhaar card copy must be a PDF no larger than 1 MB." }, { status: 400 });
    }
    if (!(await matchesFileSignature(aadhaarDocument))) {
      return NextResponse.json({ error: "The Aadhaar document does not appear to be a valid PDF." }, { status: 400 });
    }
    if (files.length < 1 || files.length > 3) {
      return NextResponse.json({ error: "Upload one to three address-proof documents." }, { status: 400 });
    }
    if (files.reduce((total, file) => total + file.size, 0) > 3 * maxFileSize) {
      return NextResponse.json({ error: "The combined document upload must not exceed 3 MB." }, { status: 400 });
    }
    if (files.some((file) => !allowedTypes.has(file.type) || file.size > maxFileSize)) {
      return NextResponse.json({ error: "Documents must be PDF, JPEG or PNG and no larger than 1 MB each." }, { status: 400 });
    }
    for (const file of files) {
      if (!(await matchesFileSignature(file))) {
        return NextResponse.json({ error: "A document does not match its declared file type." }, { status: 400 });
      }
    }

    const manageToken = createManageToken();
    const tokenHash = secureTokenHash(manageToken);
    const identityHash = hashSensitiveValue(parsed.data.passportNumber, "BOOKING_TOKEN_SECRET");
    const aadhaarHash = hashSensitiveValue(`aadhaar:${parsed.data.aadhaarNumber}`, "BOOKING_TOKEN_SECRET");
    const aadhaarCiphertext = encryptAadhaarNumber(parsed.data.aadhaarNumber);
    const documents = [];
    const requiredDocuments = [
      { file: aadhaarDocument, category: "aadhaar" },
      ...files.map((file) => ({ file, category: "address_proof" })),
    ];
    for (const { file, category } of requiredDocuments) {
      const objectPath = `${randomUUID()}/${randomUUID()}`;
      const { url, serviceKey } = getSupabaseCredentials();
      const uploadResponse = await fetch(
        `${url}${supabaseStoragePath(bucket, objectPath)}`,
        {
          method: "POST",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": file.type,
            "x-upsert": "false",
          },
          body: new Uint8Array(await file.arrayBuffer()),
        },
      );
      if (!uploadResponse.ok) {
        throw new RequestError("Secure document upload failed. Please try again.", 503);
      }
      uploadedPaths.push(objectPath);
      documents.push({
        path: objectPath,
        name: file.name.replace(/[^\w .()-]/g, "_").slice(0, 150),
        type: file.type,
        size: file.size,
        category,
      });
    }

    const result = await supabaseRequest<Array<{
      registration_id: string;
      appointment_id: string;
      registration_number: string;
      appointment_date: string;
      session_time: string;
    }>>(
      "/rest/v1/rpc/create_vaccination_booking",
      {
        method: "POST",
        serviceRole: true,
        body: JSON.stringify({
          p_full_name: parsed.data.fullName,
          p_email: parsed.data.email || "",
          p_phone: parsed.data.phone,
          p_identity_hash: identityHash,
          p_session_id: parsed.data.sessionId,
          p_booking_token_hash: tokenHash,
          p_documents: documents,
          p_terms_accepted: true,
          p_accepted_terms_count: YELLOW_FEVER_TERMS_COUNT,
          p_consent_given: true,
          p_terms_version: YELLOW_FEVER_TERMS_VERSION,
          p_consent_timestamp: new Date(termsAcceptance.consentAcceptedAt).toISOString(),
          p_aadhaar_ciphertext: aadhaarCiphertext,
          p_aadhaar_hash: aadhaarHash,
          p_aadhaar_last4: parsed.data.aadhaarNumber.slice(-4),
        }),
      },
    );
    if (!result?.length) throw new RequestError("The booking could not be confirmed.", 503);

    return NextResponse.json({
      ok: true,
      bookingReference: result[0].registration_id,
      registrationNumber: result[0].registration_number,
      appointmentDate: result[0].appointment_date,
      sessionTime: result[0].session_time,
      message: "Your appointment is confirmed.",
    }, { status: 201 });
  } catch (error) {
    if (uploadedPaths.length > 0 && isSupabaseConfigured()) {
      try {
        const { url, serviceKey } = getSupabaseCredentials();
        const cleanup = await fetch(`${url}/storage/v1/object/${bucket}`, {
          method: "DELETE",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ prefixes: uploadedPaths }),
        });
        if (!cleanup.ok) {
          console.error("Vaccination document cleanup failed after booking error.", {
            uploadedDocumentCount: uploadedPaths.length,
            status: cleanup.status,
          });
        }
      } catch (cleanupError) {
        console.error("Vaccination document cleanup request failed.", cleanupError);
      }
    }
    if (error instanceof RequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message.includes("DUPLICATE_BOOKING")) {
      return NextResponse.json({ error: "An active booking already exists for these passport details." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_FULL")) {
      return NextResponse.json({ error: "That appointment filled while you were registering. Choose another session." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_DAY_FULL")) {
      return NextResponse.json({ error: "That date reached its 40-patient limit while you were registering. Choose another date." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_UNAVAILABLE")) {
      return NextResponse.json({ error: "That appointment is no longer available." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("TERMS_CONSENT_REQUIRED")) {
      return NextResponse.json({ error: "Accept all 29 terms and the final consent declaration before registering." }, { status: 403 });
    }
    if (error instanceof Error && error.message.includes("AADHAAR_REQUIRED")) {
      return NextResponse.json({ error: "Enter a valid Aadhaar number and upload its PDF copy." }, { status: 400 });
    }
    if (error instanceof Error && error.message.includes("BOOKING_DISABLED")) {
      return NextResponse.json({ error: "Online booking has not been enabled by the hospital." }, { status: 503 });
    }
    return NextResponse.json({ error: "We could not complete the booking. Please try again later." }, { status: 503 });
  }
}

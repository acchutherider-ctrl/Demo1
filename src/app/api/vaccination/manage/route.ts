import { NextRequest, NextResponse } from "next/server";
import { manageBookingSchema } from "@/lib/schemas";
import { enforceRateLimit, requireSameOrigin, RequestError, secureTokenHash } from "@/lib/security";
import { isSupabaseConfigured, supabaseRequest } from "@/lib/supabase/rest";

export async function POST(request: NextRequest) {
  try {
    await requireSameOrigin();
    await enforceRateLimit("vaccination-manage", 8, 3600);
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: "Booking management is not configured yet." }, { status: 503 });
    }
    const parsed = manageBookingSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter a valid management code and action." }, { status: 400 });
    }
    const result = await supabaseRequest<boolean>("/rest/v1/rpc/manage_vaccination_booking", {
      method: "POST",
      serviceRole: true,
      body: JSON.stringify({
        p_booking_token_hash: secureTokenHash(parsed.data.token),
        p_action: parsed.data.action,
        p_new_session_id: parsed.data.sessionId ?? null,
        p_reason: parsed.data.reason ?? "",
      }),
    });
    if (result !== true) return NextResponse.json({ error: "We could not update this booking." }, { status: 409 });
    return NextResponse.json({ ok: true, message: parsed.data.action === "cancel" ? "Booking cancelled." : "Appointment rescheduled." });
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message.includes("SESSION_FULL")) {
      return NextResponse.json({ error: "That session is full. Please choose another." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_DAY_FULL")) {
      return NextResponse.json({ error: "That date has reached its 40-patient limit. Please choose another date." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_UNAVAILABLE")) {
      return NextResponse.json({ error: "That session is no longer available." }, { status: 409 });
    }
    return NextResponse.json({ error: "We could not find or update this booking." }, { status: 409 });
  }
}

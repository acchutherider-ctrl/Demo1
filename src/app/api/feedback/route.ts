import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, requireSameOrigin, RequestError } from "@/lib/security";
import { isSupabaseConfigured, supabaseRequest } from "@/lib/supabase/rest";

export async function POST(request: NextRequest) {
  try {
    await requireSameOrigin();
    await enforceRateLimit("feedback", 5, 3600);
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: "Feedback is temporarily unavailable." }, { status: 503 });
    }
    const input = await request.json() as Record<string, unknown>;
    const name = typeof input.name === "string" ? input.name.trim().slice(0, 120) : "";
    const email = typeof input.email === "string" ? input.email.trim().slice(0, 254) : "";
    const category = input.category;
    const message = typeof input.message === "string" ? input.message.trim() : "";
    if (
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
      !["website", "accessibility", "service", "other"].includes(String(category)) ||
      message.length < 10 || message.length > 2000
    ) {
      return NextResponse.json({ error: "Check the feedback details and try again." }, { status: 400 });
    }
    await supabaseRequest("/rest/v1/feedback", {
      method: "POST",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ name: name || null, email: email || null, category, message }),
    });
    return NextResponse.json({ ok: true, message: "Thank you. Your feedback has been received." });
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "We could not submit feedback right now." }, { status: 503 });
  }
}

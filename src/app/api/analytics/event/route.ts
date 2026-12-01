import { createHash, createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, requireSameOrigin, RequestError } from "@/lib/security";
import { isSupabaseConfigured, supabaseRequest } from "@/lib/supabase/rest";

function classifyDevice(agent: string): string {
  if (/ipad|tablet/i.test(agent)) return "tablet";
  if (/mobile|android|iphone/i.test(agent)) return "mobile";
  if (/windows|macintosh|linux|x11/i.test(agent)) return "desktop";
  return "unknown";
}

function classifyBrowser(agent: string): string {
  if (/edg\//i.test(agent)) return "Edge";
  if (/firefox\//i.test(agent)) return "Firefox";
  if (/chrome\//i.test(agent) && !/edg\//i.test(agent)) return "Chrome";
  if (/safari\//i.test(agent) && !/chrome\//i.test(agent)) return "Safari";
  return "Other";
}

export async function POST(request: NextRequest) {
  try {
    await requireSameOrigin();
    await enforceRateLimit("analytics-event", 100, 3600);
    if (!isSupabaseConfigured()) return NextResponse.json({ ok: false }, { status: 503 });
    const analyticsSettings = await supabaseRequest<Array<{ value: { enabled?: boolean } }>>(
      "/rest/v1/site_settings?select=value&key=eq.analytics&limit=1",
      { serviceRole: true },
    );
    if (analyticsSettings[0]?.value.enabled === false) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }
    const consent = request.cookies.get("cvrg_analytics_consent")?.value;
    if (consent !== "accepted") return NextResponse.json({ ok: false }, { status: 403 });
    const input = await request.json() as { path?: unknown; visitorId?: unknown };
    const path = typeof input.path === "string" ? input.path : "";
    const visitorId = typeof input.visitorId === "string" ? input.visitorId : "";
    if (!/^\/[a-zA-Z0-9/_-]{0,180}$/.test(path) || !/^[a-f0-9-]{36}$/i.test(visitorId)) {
      return NextResponse.json({ error: "Invalid analytics event." }, { status: 400 });
    }
    const agent = (request.headers.get("user-agent") ?? "").slice(0, 300);
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unavailable";
    const salt = process.env.ANALYTICS_HASH_SALT;
    if (!salt || salt.length < 32) throw new RequestError("Analytics privacy settings are not configured.", 503);
    const visitorDigest = createHmac("sha256", salt)
      .update(`${visitorId}:${createHash("sha256").update(forwarded).digest("hex")}`)
      .digest("hex");
    const referrer = request.headers.get("referer");
    let referralSource: string | null = null;
    if (referrer) {
      try {
        const source = new URL(referrer);
        if (source.host !== request.headers.get("host")) referralSource = source.host.slice(0, 255);
      } catch {
        referralSource = null;
      }
    }
    await supabaseRequest("/rest/v1/visitor_events", {
      method: "POST",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        path,
        visitor_digest: visitorDigest,
        device_category: classifyDevice(agent),
        browser_name: classifyBrowser(agent),
        user_agent_summary: agent.slice(0, 120),
        referral_source: referralSource,
      }),
    });
    return NextResponse.json({ ok: true }, { status: 202 });
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Analytics event was not recorded." }, { status: 503 });
  }
}

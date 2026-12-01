import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { requireSameOrigin } from "@/lib/security";
import { supabaseRequest } from "@/lib/supabase/rest";

export async function GET(request: NextRequest) {
  const admin = await getAdminContext("analytics:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to view analytics." }, { status: 403 });
  const token = (await cookies()).get("cvrg_session")?.value;
  if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const from = params.get("from");
  const to = params.get("to");
  const path = params.get("path");
  const device = params.get("device");
  if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
    return NextResponse.json({ error: "Use valid dates for the report filter." }, { status: 400 });
  }
  const filters = [`select=id,event_at,path,approximate_country,approximate_state,approximate_city,device_category,browser_name,referral_source,metadata_override`];
  if (from) filters.push(`event_at=gte.${encodeURIComponent(`${from}T00:00:00Z`)}`);
  if (to) filters.push(`event_at=lt.${encodeURIComponent(`${to}T23:59:59.999Z`)}`);
  if (path && /^\/[a-zA-Z0-9/_-]{0,180}$/.test(path)) filters.push(`path=eq.${encodeURIComponent(path)}`);
  if (device && ["mobile", "tablet", "desktop", "unknown"].includes(device)) filters.push(`device_category=eq.${device}`);
  filters.push("order=event_at.desc", "limit=1000");
  try {
    const summaryFilters = ["select=event_count,unique_visitors"];
    if (from) summaryFilters.push(`event_day=gte.${from}`);
    if (to) summaryFilters.push(`event_day=lte.${to}`);
    if (path && /^\/[a-zA-Z0-9/_-]{0,180}$/.test(path)) summaryFilters.push(`path=eq.${encodeURIComponent(path)}`);
    if (device && ["mobile", "tablet", "desktop", "unknown"].includes(device)) summaryFilters.push(`device_category=eq.${device}`);
    const [events, daily] = await Promise.all([
      supabaseRequest<Array<Record<string, unknown>>>(`/rest/v1/visitor_events?${filters.join("&")}`, { bearer: token }),
      supabaseRequest<Array<{ event_count: number; unique_visitors: number }>>(
        `/rest/v1/daily_analytics?${summaryFilters.join("&")}`,
        { bearer: token },
      ),
    ]);
    const summary = daily.reduce((total, row) => ({
      events: total.events + Number(row.event_count),
      uniqueGroupCounts: total.uniqueGroupCounts + Number(row.unique_visitors),
    }), { events: 0, uniqueGroupCounts: 0 });
    return NextResponse.json({ events, summary });
  } catch {
    return NextResponse.json({ error: "Analytics data could not be loaded." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext("analytics:write");
    if (!admin) return NextResponse.json({ error: "You are not authorised to correct analytics metadata." }, { status: 403 });
    const input = await request.json() as { id?: unknown; metadata?: unknown };
    if (typeof input.id !== "string" || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(input.id) ||
      !input.metadata || typeof input.metadata !== "object" || Array.isArray(input.metadata)) {
      return NextResponse.json({ error: "Provide a valid event and metadata object." }, { status: 400 });
    }
    const token = (await cookies()).get("cvrg_session")?.value;
    if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
    const metadata = input.metadata as Record<string, unknown>;
    if (JSON.stringify(metadata).length > 2000) return NextResponse.json({ error: "Metadata is too large." }, { status: 400 });
    const permittedFields = new Set([
      "approximate_country", "approximate_state", "approximate_city",
      "device_category", "browser_name", "referral_source",
    ]);
    if (Object.entries(metadata).some(([key, value]) =>
      !permittedFields.has(key) || typeof value !== "string" || value.length > 255)) {
      return NextResponse.json({ error: "Only approved visitor metadata fields may be corrected." }, { status: 400 });
    }
    const updated = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/visitor_events?id=eq.${encodeURIComponent(input.id)}&select=id,metadata_override`,
      {
        method: "PATCH",
        bearer: token,
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ metadata_override: metadata }),
      },
    );
    if (!updated.length) return NextResponse.json({ error: "Event not found or not editable." }, { status: 404 });
    return NextResponse.json({ ok: true, event: updated[0] });
  } catch {
    return NextResponse.json({ error: "The metadata correction could not be saved." }, { status: 503 });
  }
}

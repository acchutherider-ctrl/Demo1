import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { requireSameOrigin } from "@/lib/security";
import { supabaseRequest } from "@/lib/supabase/rest";

const settingKeys = new Set(["booking", "analytics", "retention"]);

export async function GET() {
  const admin = await getAdminContext();
  if (!admin?.isSuperAdmin) return NextResponse.json({ error: "Only a Super Admin may view site settings." }, { status: 403 });
  try {
    const settings = await supabaseRequest<Array<{ key: string; value: Record<string, unknown>; updated_at: string }>>(
      "/rest/v1/site_settings?select=key,value,updated_at&order=key.asc",
      { serviceRole: true },
    );
    return NextResponse.json({ settings });
  } catch {
    return NextResponse.json({ error: "Site settings could not be loaded." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext();
    if (!admin?.isSuperAdmin) return NextResponse.json({ error: "Only a Super Admin may change site settings." }, { status: 403 });
    const input = await request.json() as { key?: unknown; value?: unknown };
    if (typeof input.key !== "string" || !settingKeys.has(input.key) ||
      !input.value || typeof input.value !== "object" || Array.isArray(input.value)) {
      return NextResponse.json({ error: "Select a valid site setting." }, { status: 400 });
    }
    const value = input.value as Record<string, unknown>;
    if (input.key === "booking" && typeof value.enabled !== "boolean") {
      return NextResponse.json({ error: "Booking enabled must be on or off." }, { status: 400 });
    }
    if (input.key === "analytics" &&
      (typeof value.enabled !== "boolean" || value.geolocation_enabled !== false)) {
      return NextResponse.json({ error: "Analytics location inference is disabled until specifically reviewed." }, { status: 400 });
    }
    if (input.key === "retention") {
      for (const field of ["visitor_events_days", "feedback_days", "cancelled_registration_days"]) {
        const days = value[field];
        if (typeof days !== "number" || !Number.isInteger(days) || days < 30 || days > 3650) {
          return NextResponse.json({ error: `Retention period ${field} must be 30–3,650 days.` }, { status: 400 });
        }
      }
    }
    const previous = await supabaseRequest<Array<{ value: Record<string, unknown> }>>(
      `/rest/v1/site_settings?select=value&key=eq.${encodeURIComponent(input.key)}&limit=1`,
      { serviceRole: true },
    );
    await supabaseRequest(`/rest/v1/site_settings?key=eq.${encodeURIComponent(input.key)}`, {
      method: "PATCH",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ value, updated_by: admin.userId, updated_at: new Date().toISOString() }),
    });
    await supabaseRequest("/rest/v1/audit_logs", {
      method: "POST",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        actor_id: admin.userId,
        action: "site_setting.updated",
        entity_type: "site_setting",
        entity_id: input.key,
        before_data: previous[0]?.value ?? {},
        after_data: value,
      }),
    });
    return NextResponse.json({ ok: true, message: "Setting updated and recorded in the audit log." });
  } catch {
    return NextResponse.json({ error: "Site setting could not be saved." }, { status: 503 });
  }
}

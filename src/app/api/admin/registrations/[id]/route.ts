import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { requireSameOrigin, RequestError } from "@/lib/security";
import { cookies } from "next/headers";
import { supabaseRequest } from "@/lib/supabase/rest";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext("registrations:write");
    if (!admin) return NextResponse.json({ error: "You are not authorised to edit registrations." }, { status: 403 });
    const { id } = await context.params;
    if (!/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
      return NextResponse.json({ error: "Invalid registration reference." }, { status: 400 });
    }
    const input = await request.json() as Record<string, unknown>;
    const version = Number(input.version);
    if (!Number.isInteger(version) || version < 1) {
      return NextResponse.json({ error: "A current record version is required." }, { status: 400 });
    }
    const updates: Record<string, unknown> = {};
    for (const field of ["full_name", "email", "phone", "internal_notes"] as const) {
      if (field in input) {
        if (typeof input[field] !== "string") return NextResponse.json({ error: `Invalid ${field}.` }, { status: 400 });
        const maximum = field === "internal_notes" ? 4000 : field === "email" ? 254 : field === "phone" ? 24 : 120;
        const value = input[field].trim();
        if (value.length > maximum || (field === "full_name" && value.length < 2)) {
          return NextResponse.json({ error: `Check the ${field.replace("_", " ")} value.` }, { status: 400 });
        }
        if (field === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
        }
        updates[field] = field === "email" ? value || null : value;
      }
    }
    if (typeof input.status === "string") {
      if (!["pending", "confirmed", "cancelled"].includes(input.status)) {
        return NextResponse.json({ error: "Invalid registration status." }, { status: 400 });
      }
      updates.status = input.status;
    }
    if (typeof input.session_id === "string" && input.session_id) {
      if (!/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(input.session_id)) {
        return NextResponse.json({ error: "Choose a valid appointment session." }, { status: 400 });
      }
      updates.session_id = input.session_id;
    }
    const token = (await cookies()).get("cvrg_session")?.value;
    if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
    const updated = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/rpc/admin_update_vaccination_registration`,
      {
        method: "POST",
        bearer: token,
        body: JSON.stringify({
          p_registration_id: id,
          p_expected_version: version,
          p_changes: updates,
          p_actor_id: admin.userId,
        }),
      },
    );
    if (!updated?.length) return NextResponse.json({ error: "The record changed. Reload and retry your edit." }, { status: 409 });
    return NextResponse.json({ ok: true, registration: updated[0] });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof Error && error.message.includes("VERSION_CONFLICT")) {
      return NextResponse.json({ error: "The record changed. Reload and retry your edit." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_FULL")) {
      return NextResponse.json({ error: "The destination appointment is full." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_DAY_FULL")) {
      return NextResponse.json({ error: "The destination date has reached its 40-patient limit." }, { status: 409 });
    }
    return NextResponse.json({ error: "The registration could not be updated." }, { status: 503 });
  }
}

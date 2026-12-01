import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { enforceRateLimit, requireSameOrigin, RequestError } from "@/lib/security";
import { getSupabaseCredentials, supabaseRequest } from "@/lib/supabase/rest";

export async function POST(request: NextRequest) {
  try {
    await requireSameOrigin();
    await enforceRateLimit("super-admin-invite", 5, 3600);
    const admin = await getAdminContext();
    if (!admin?.isSuperAdmin) return NextResponse.json({ error: "Only a Super Admin may invite administrators." }, { status: 403 });
    const input = await request.json() as { email?: unknown; roleId?: unknown };
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const roleId = typeof input.roleId === "string" ? input.roleId : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(roleId)) {
      return NextResponse.json({ error: "Enter a valid email and staff role." }, { status: 400 });
    }

    const roles = await supabaseRequest<Array<{ id: string; name: string; is_super_admin: boolean }>>(
      `/rest/v1/roles?select=id,name,is_super_admin&id=eq.${encodeURIComponent(roleId)}&limit=1`,
      { serviceRole: true },
    );
    if (!roles.length || roles[0].is_super_admin) {
      return NextResponse.json({ error: "Choose an existing non-Super Admin role." }, { status: 400 });
    }
    const { url, serviceKey } = getSupabaseCredentials();
    const inviteResponse = await fetch(`${url}/auth/v1/invite`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, data: { display_name: email } }),
    });
    if (!inviteResponse.ok) {
      return NextResponse.json(
        { error: "The invitation could not be sent. Check the email and Supabase Auth configuration." },
        { status: inviteResponse.status === 422 ? 409 : 503 },
      );
    }
    const invitedUser = await inviteResponse.json() as { id?: string };
    if (!invitedUser.id) return NextResponse.json({ error: "Invitation created but account provisioning could not be confirmed." }, { status: 503 });
    await supabaseRequest("/rest/v1/profiles?on_conflict=id", {
      method: "POST",
      serviceRole: true,
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ id: invitedUser.id, display_name: email, role_id: roleId }),
    });
    await supabaseRequest("/rest/v1/audit_logs", {
      method: "POST",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        actor_id: admin.userId,
        action: "admin.invited",
        entity_type: "profile",
        entity_id: invitedUser.id,
        after_data: { email, role: roles[0].name },
      }),
    });
    return NextResponse.json({ ok: true, message: `Invitation sent to ${email}.` }, { status: 201 });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Administrator invitation failed." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext();
    if (!admin?.isSuperAdmin) return NextResponse.json({ error: "Only a Super Admin may change administrator roles." }, { status: 403 });
    const input = await request.json() as { userId?: unknown; roleId?: unknown };
    if (typeof input.userId !== "string" || typeof input.roleId !== "string" ||
      !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(input.userId) ||
      !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(input.roleId)) {
      return NextResponse.json({ error: "Provide a valid staff account and role." }, { status: 400 });
    }
    if (input.userId === admin.userId) {
      return NextResponse.json({ error: "You cannot change your own administrator role." }, { status: 400 });
    }
    const roles = await supabaseRequest<Array<{ id: string; name: string; is_super_admin: boolean }>>(
      `/rest/v1/roles?select=id,name,is_super_admin&id=eq.${encodeURIComponent(input.roleId)}&limit=1`,
      { serviceRole: true },
    );
    if (!roles.length || roles[0].is_super_admin) {
      return NextResponse.json({ error: "Choose an existing non-Super Admin role." }, { status: 400 });
    }
    const profiles = await supabaseRequest<Array<{ role_id: string | null }>>(
      `/rest/v1/profiles?select=role_id&id=eq.${encodeURIComponent(input.userId)}&limit=1`,
      { serviceRole: true },
    );
    if (!profiles.length) return NextResponse.json({ error: "Staff account was not found." }, { status: 404 });
    await supabaseRequest(`/rest/v1/profiles?id=eq.${encodeURIComponent(input.userId)}`, {
      method: "PATCH",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ role_id: input.roleId, updated_at: new Date().toISOString() }),
    });
    await supabaseRequest("/rest/v1/audit_logs", {
      method: "POST",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        actor_id: admin.userId,
        action: "admin.role_changed",
        entity_type: "profile",
        entity_id: input.userId,
        before_data: { role_id: profiles[0].role_id },
        after_data: { role_id: input.roleId },
      }),
    });
    return NextResponse.json({ ok: true, message: "Administrator role updated." });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Administrator role could not be updated." }, { status: 503 });
  }
}

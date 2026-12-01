import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { requireSameOrigin } from "@/lib/security";
import { getSupabaseCredentials, supabaseRequest } from "@/lib/supabase/rest";

const allowedPermissions = new Set([
  "content:read", "content:write", "registrations:read", "registrations:write",
  "analytics:read", "analytics:write", "feedback:read", "audit:read",
  "reports:export", "admins:manage", "settings:manage",
]);

export async function PATCH(request: NextRequest) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext();
    if (!admin?.isSuperAdmin) return NextResponse.json({ error: "Only a Super Admin may update roles." }, { status: 403 });
    const input = await request.json() as { roleId?: unknown; permissions?: unknown };
    if (typeof input.roleId !== "string" || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(input.roleId) ||
      !input.permissions || typeof input.permissions !== "object" || Array.isArray(input.permissions)) {
      return NextResponse.json({ error: "Provide a role and permission settings." }, { status: 400 });
    }
    const permissions = input.permissions as Record<string, unknown>;
    if (Object.keys(permissions).some((key) => !allowedPermissions.has(key)) ||
      Object.values(permissions).some((value) => typeof value !== "boolean")) {
      return NextResponse.json({ error: "The permission list contains invalid values." }, { status: 400 });
    }
    const roles = await supabaseRequest<Array<{ id: string; name: string; is_super_admin: boolean; permissions: Record<string, boolean> }>>(
      `/rest/v1/roles?select=id,name,is_super_admin,permissions&id=eq.${encodeURIComponent(input.roleId)}&limit=1`,
      { serviceRole: true },
    );
    if (!roles.length || roles[0].is_super_admin) {
      return NextResponse.json({ error: "Super Admin privileges cannot be changed here." }, { status: 400 });
    }
    const merged = { ...roles[0].permissions, ...permissions };
    const { url, serviceKey } = getSupabaseCredentials();
    const updated = await fetch(`${url}/rest/v1/roles?id=eq.${encodeURIComponent(input.roleId)}`, {
      method: "PATCH",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ permissions: merged }),
    });
    if (!updated.ok) return NextResponse.json({ error: "Role permissions could not be updated." }, { status: 503 });
    await supabaseRequest("/rest/v1/audit_logs", {
      method: "POST",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        actor_id: admin.userId,
        action: "role.permissions_updated",
        entity_type: "role",
        entity_id: input.roleId,
        before_data: { permissions: roles[0].permissions },
        after_data: { permissions: merged },
      }),
    });
    return NextResponse.json({ ok: true, permissions: merged });
  } catch {
    return NextResponse.json({ error: "Role permissions could not be updated." }, { status: 503 });
  }
}

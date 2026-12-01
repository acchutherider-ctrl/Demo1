import "server-only";

import { cookies } from "next/headers";
import { supabaseRequest } from "@/lib/supabase/rest";

export type AdminPermission =
  | "content:read"
  | "content:write"
  | "registrations:read"
  | "registrations:write"
  | "analytics:read"
  | "analytics:write"
  | "feedback:read"
  | "audit:read"
  | "reports:export"
  | "admins:manage"
  | "settings:manage";

export type AdminContext = {
  userId: string;
  email: string;
  roleName: string;
  permissions: Record<string, boolean>;
  isSuperAdmin: boolean;
};

export async function getAdminContext(
  permission?: AdminPermission,
): Promise<AdminContext | null> {
  const token = (await cookies()).get("cvrg_session")?.value;
  if (!token) return null;

  try {
    const user = await supabaseRequest<{ id: string; email?: string }>(
      "/auth/v1/user",
      { bearer: token },
    );
    const profiles = await supabaseRequest<Array<{ role_id: string | null }>>(
      `/rest/v1/profiles?select=role_id&id=eq.${encodeURIComponent(user.id)}&limit=1`,
      { bearer: token },
    );
    if (!profiles[0]?.role_id) return null;
    const roles = await supabaseRequest<Array<{
      name: string;
      permissions: Record<string, boolean>;
      is_super_admin: boolean;
    }>>(
      `/rest/v1/roles?select=name,permissions,is_super_admin&id=eq.${encodeURIComponent(profiles[0].role_id)}&limit=1`,
      { bearer: token },
    );
    const role = roles[0];
    if (!role) return null;

    const permissions =
      role.permissions && typeof role.permissions === "object"
        ? role.permissions
        : {};
    const isSuperAdmin = role.is_super_admin === true;
    if (permission && !isSuperAdmin && permissions[permission] !== true) return null;

    return {
      userId: user.id,
      email: user.email ?? "",
      roleName: role.name,
      permissions,
      isSuperAdmin,
    };
  } catch {
    return null;
  }
}

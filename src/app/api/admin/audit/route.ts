import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { supabaseRequest } from "@/lib/supabase/rest";

export async function GET() {
  const admin = await getAdminContext("audit:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to view audit logs." }, { status: 403 });
  const token = (await cookies()).get("cvrg_session")?.value;
  if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  try {
    const logs = await supabaseRequest<Array<Record<string, unknown>>>(
      "/rest/v1/audit_logs?select=id,actor_id,action,entity_type,entity_id,before_data,after_data,created_at&order=created_at.desc&limit=500",
      { bearer: token },
    );
    return NextResponse.json({ logs });
  } catch {
    return NextResponse.json({ error: "Audit logs could not be loaded." }, { status: 503 });
  }
}

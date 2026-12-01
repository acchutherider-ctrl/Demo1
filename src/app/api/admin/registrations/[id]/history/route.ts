import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { supabaseRequest } from "@/lib/supabase/rest";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getAdminContext("registrations:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to review registration history." }, { status: 403 });
  const { id } = await context.params;
  if (!/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid registration reference." }, { status: 400 });
  }
  const token = (await cookies()).get("cvrg_session")?.value;
  if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  try {
    const history = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/audit_logs?select=actor_id,action,before_data,after_data,created_at&entity_type=eq.vaccination_registration&entity_id=eq.${encodeURIComponent(id)}&order=created_at.desc&limit=100`,
      { bearer: token },
    );
    return NextResponse.json({ history });
  } catch {
    return NextResponse.json({ error: "Registration history could not be loaded." }, { status: 503 });
  }
}

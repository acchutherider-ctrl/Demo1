import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { requireSameOrigin } from "@/lib/security";
import { supabaseRequest } from "@/lib/supabase/rest";

export async function GET() {
  const admin = await getAdminContext("feedback:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to view feedback." }, { status: 403 });
  const token = (await cookies()).get("cvrg_session")?.value;
  if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  try {
    const feedback = await supabaseRequest<Array<Record<string, unknown>>>(
      "/rest/v1/feedback?select=id,name,email,category,message,status,created_at&order=created_at.desc&limit=500",
      { bearer: token },
    );
    return NextResponse.json({ feedback });
  } catch {
    return NextResponse.json({ error: "Feedback could not be loaded." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext("feedback:read");
    if (!admin) return NextResponse.json({ error: "You are not authorised to edit feedback status." }, { status: 403 });
    const input = await request.json() as { id?: unknown; status?: unknown };
    if (typeof input.id !== "string" || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(input.id) ||
      !["new", "reviewing", "resolved"].includes(String(input.status))) {
      return NextResponse.json({ error: "Select a valid feedback status." }, { status: 400 });
    }
    const token = (await cookies()).get("cvrg_session")?.value;
    if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
    const updated = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/feedback?id=eq.${encodeURIComponent(input.id)}&select=id,status`,
      {
        method: "PATCH",
        bearer: token,
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: input.status }),
      },
    );
    if (!updated.length) return NextResponse.json({ error: "Feedback item not found." }, { status: 404 });
    return NextResponse.json({ ok: true, item: updated[0] });
  } catch {
    return NextResponse.json({ error: "Feedback status could not be changed." }, { status: 503 });
  }
}

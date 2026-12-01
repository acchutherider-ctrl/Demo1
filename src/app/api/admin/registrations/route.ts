import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";

export async function GET(request: NextRequest) {
  const admin = await getAdminContext("registrations:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to view registrations." }, { status: 403 });
  const token = (await cookies()).get("cvrg_session")?.value;
  if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const status = params.get("status");
  const from = params.get("from");
  const to = params.get("to");
  const filters = ["select=id,full_name,email,phone,status,version,internal_notes,terms_accepted,accepted_terms_count,consent_given,terms_version,consent_timestamp,created_at,updated_at,appointments(session_id,status,vaccination_sessions(session_date,starts_at,ends_at))"];
  if (status && ["pending", "confirmed", "cancelled"].includes(status)) filters.push(`status=eq.${status}`);
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) filters.push(`created_at=gte.${encodeURIComponent(`${from}T00:00:00Z`)}`);
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) filters.push(`created_at=lt.${encodeURIComponent(`${to}T23:59:59.999Z`)}`);
  filters.push("order=created_at.desc", "limit=500");
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/vaccination_registrations?${filters.join("&")}`,
      { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", Authorization: `Bearer ${token}` }, cache: "no-store" },
    );
    if (!response.ok) return NextResponse.json({ error: "Registration records could not be loaded." }, { status: 503 });
    return NextResponse.json({ registrations: await response.json() });
  } catch {
    return NextResponse.json({ error: "Registration records could not be loaded." }, { status: 503 });
  }
}

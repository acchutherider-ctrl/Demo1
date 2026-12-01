import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { requireSameOrigin } from "@/lib/security";
import { supabaseRequest } from "@/lib/supabase/rest";
import { APPOINTMENT_SLOT_CAPACITY, getAppointmentSlotEnd } from "@/lib/vaccination-schedule";

export async function GET(request: NextRequest) {
  const admin = await getAdminContext("registrations:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to view appointment sessions." }, { status: 403 });
  const token = (await cookies()).get("cvrg_session")?.value;
  if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  try {
    const from = request.nextUrl.searchParams.get("from");
    const to = request.nextUrl.searchParams.get("to");
    if (from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) &&
      to >= from && (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 <= 370) {
      await supabaseRequest("/rest/v1/rpc/ensure_vaccination_calendar_sessions", {
        method: "POST",
        serviceRole: true,
        body: JSON.stringify({ p_from_date: from, p_to_date: to }),
      });
    }
    const filters = [
      "select=id,session_date,starts_at,ends_at,session_time,capacity,total_capacity,booked_count,status,active,appointments(id,status,registration_number,registration_id,vaccination_registrations(full_name,phone,email))",
    ];
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) filters.push(`session_date=gte.${from}`);
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) filters.push(`session_date=lte.${to}`);
    filters.push("order=session_date.asc,starts_at.asc", "limit=500");
    const sessions = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/vaccination_sessions?${filters.join("&")}`,
      { bearer: token },
    );
    return NextResponse.json({ sessions }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Appointment sessions could not be loaded." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  return saveSession(request, null);
}

export async function PATCH(request: NextRequest) {
  try {
    await requireSameOrigin();
    const body = await request.json() as { id?: unknown } & Record<string, unknown>;
    if (typeof body.id !== "string" || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(body.id)) {
      return NextResponse.json({ error: "Invalid session reference." }, { status: 400 });
    }
    return saveSession(request, body.id, body);
  } catch {
    return NextResponse.json({ error: "The session update request was invalid." }, { status: 400 });
  }
}

async function saveSession(request: NextRequest, sessionId: string | null, supplied?: Record<string, unknown>) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext("registrations:write");
    if (!admin) return NextResponse.json({ error: "You are not authorised to schedule appointments." }, { status: 403 });
    const input = supplied ?? await request.json() as Record<string, unknown>;
    const sessionDate = typeof input.session_date === "string" ? input.session_date : "";
    const startsAt = typeof input.starts_at === "string" ? input.starts_at : "";
    const endsAt = getAppointmentSlotEnd(startsAt);
    const capacity = Number(input.capacity);
    if (input.active !== undefined && !["on", "false", true, false].includes(input.active as string | boolean)) {
      return NextResponse.json({ error: "Select whether the session is available." }, { status: 400 });
    }
    const active = input.active === "false" ? false : input.active === false ? false : true;
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(sessionDate) ? new Date(`${sessionDate}T00:00:00Z`) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== sessionDate ||
      ![1, 3, 5].includes(parsedDate.getUTCDay() || 7) ||
      !endsAt ||
      !Number.isInteger(capacity) || capacity !== APPOINTMENT_SLOT_CAPACITY) {
      return NextResponse.json({ error: "Choose a future Monday, Wednesday or Friday, a 30-minute window between 10:00 AM and 4:30 PM outside lunch, and a capacity of 5." }, { status: 400 });
    }
    const token = (await cookies()).get("cvrg_session")?.value;
    if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
    const saved = await supabaseRequest<Array<Record<string, unknown>>>(
      "/rest/v1/rpc/admin_save_vaccination_session",
      {
        method: "POST",
        bearer: token,
        body: JSON.stringify({
          p_session_id: sessionId,
          p_session_date: sessionDate,
          p_starts_at: startsAt,
          p_ends_at: endsAt,
          p_capacity: capacity,
          p_active: active,
        }),
      },
    );
    return NextResponse.json({ ok: true, session: saved[0] }, { status: sessionId ? 200 : 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("CAPACITY_BELOW_BOOKINGS")) {
      return NextResponse.json({ error: "Capacity cannot be lower than the number of active appointments." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_NOT_FOUND")) {
      return NextResponse.json({ error: "Appointment session was not found." }, { status: 404 });
    }
    if (error instanceof Error && error.message.includes("SESSION_OVERLAP")) {
      return NextResponse.json({ error: "This session overlaps another scheduled session." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("SESSION_HAS_BOOKINGS")) {
      return NextResponse.json({ error: "A session with active appointments cannot be moved; reschedule those bookings first." }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("INVALID_SESSION")) {
      return NextResponse.json({ error: "Time windows are available only on Mondays, Wednesdays and Fridays between 10:00 AM and 4:30 PM, excluding lunch and holidays, with a maximum of 5 bookings per window." }, { status: 400 });
    }
    return NextResponse.json({ error: "Appointment session could not be saved." }, { status: 503 });
  }
}

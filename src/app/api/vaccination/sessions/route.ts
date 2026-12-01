import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, RequestError } from "@/lib/security";
import { isSupabaseConfigured, supabaseRequest } from "@/lib/supabase/rest";

type CalendarDay = {
  session_date: string;
  total_capacity: number;
  booked_count: number;
  available_slots: number;
  session_status: "open" | "full" | "cancelled" | "holiday" | "closed";
  holiday_name: string | null;
  holiday_type: string | null;
};

type CalendarSlot = {
  session_id: string;
  session_date: string;
  session_time: string;
  ends_at: string;
  total_capacity: number;
  booked_count: number;
  available_slots: number;
  session_status: "open" | "full" | "cancelled" | "holiday" | "closed";
};

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function indiaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ days: [], slots: [], sessions: [], configured: false, bookingEnabled: false });
  }
  try {
    await enforceRateLimit("vaccination-calendar", 120, 3600);
    const today = indiaToday();
    const from = request.nextUrl.searchParams.get("from") ?? today;
    const defaultTo = new Date(new Date(`${today}T00:00:00Z`).getTime() + 41 * 86_400_000)
      .toISOString().slice(0, 10);
    const to = request.nextUrl.searchParams.get("to") ?? defaultTo;
    if (!isValidDate(from) || !isValidDate(to) ||
      to < from || (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 > 370) {
      return NextResponse.json({ error: "Choose a valid calendar range of no more than 371 days." }, { status: 400 });
    }

    await supabaseRequest<number>("/rest/v1/rpc/ensure_vaccination_calendar_sessions", {
      method: "POST",
      serviceRole: true,
      body: JSON.stringify({ p_from_date: from, p_to_date: to }),
    });
    const [days, slots, settings] = await Promise.all([
      supabaseRequest<CalendarDay[]>("/rest/v1/rpc/list_vaccination_calendar", {
        method: "POST",
        serviceRole: true,
        body: JSON.stringify({ p_from_date: from, p_to_date: to }),
      }),
      supabaseRequest<CalendarSlot[]>("/rest/v1/rpc/list_vaccination_time_slots", {
        method: "POST",
        serviceRole: true,
        body: JSON.stringify({ p_from_date: from, p_to_date: to }),
      }),
      supabaseRequest<Array<{ value: { enabled?: boolean } }>>(
        "/rest/v1/site_settings?select=value&key=eq.booking&limit=1",
        { serviceRole: true },
      ),
    ]);
    const sessions = slots
      .filter((slot) => slot.session_status === "open" && slot.available_slots > 0)
      .map((slot) => ({
        session_id: slot.session_id,
        session_date: slot.session_date,
        starts_at: slot.session_time,
        ends_at: slot.ends_at,
        remaining_capacity: slot.available_slots,
      }));
    return NextResponse.json({
      days,
      slots,
      sessions,
      configured: true,
      bookingEnabled: settings[0]?.value.enabled === true,
      today,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Vaccination calendar availability could not be loaded.", error);
    return NextResponse.json({ error: "Appointment availability is temporarily unavailable." }, { status: 503 });
  }
}

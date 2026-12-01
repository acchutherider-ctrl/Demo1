import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAdminContext } from "@/lib/authz";
import { requireSameOrigin } from "@/lib/security";
import { supabaseRequest } from "@/lib/supabase/rest";

type HolidayInput = { holiday_date: string; holiday_name: string };

function parseCsv(text: string): HolidayInput[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error("The CSV contains an unclosed quoted field.");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length < 2) throw new Error("The CSV must include a header and at least one holiday.");
  const headers = rows[0].map((header) => header.replace(/^\uFEFF/, "").toLowerCase());
  const dateIndex = headers.indexOf("date");
  const nameIndex = headers.indexOf("holiday_name");
  const typeIndex = headers.indexOf("holiday_type") >= 0 ? headers.indexOf("holiday_type") : headers.indexOf("type");
  if (dateIndex < 0 || nameIndex < 0) {
    throw new Error("Use CSV columns named date and holiday_name (dates must use YYYY-MM-DD).");
  }
  if (rows.length > 501) throw new Error("Import no more than 500 holidays at a time.");
  const holidays = rows.slice(1).flatMap((cells) => {
    if (typeIndex >= 0) {
      const type = (cells[typeIndex] ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      if (["restricted", "restricted_holiday", "restricted_holidays"].includes(type)) return [];
      if (!["general", "general_holiday", "general_holidays"].includes(type)) {
        throw new Error("If the CSV contains a type column, use general or restricted values. Restricted holidays will not be imported.");
      }
    }
    return [{
      holiday_date: cells[dateIndex] ?? "",
      holiday_name: cells[nameIndex] ?? "",
    }];
  });
  if (holidays.length === 0) throw new Error("The CSV contains no general holidays.");
  const seen = new Set<string>();
  for (const holiday of holidays) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holiday.holiday_date) ||
      new Date(`${holiday.holiday_date}T00:00:00Z`).toISOString().slice(0, 10) !== holiday.holiday_date ||
      holiday.holiday_name.length < 2 || holiday.holiday_name.length > 200) {
      throw new Error("Every holiday must have a valid YYYY-MM-DD date and a name between 2 and 200 characters.");
    }
    if (seen.has(holiday.holiday_date)) throw new Error(`The CSV contains duplicate date ${holiday.holiday_date}.`);
    seen.add(holiday.holiday_date);
  }
  return holidays;
}

async function adminToken(): Promise<string | null> {
  return (await cookies()).get("cvrg_session")?.value ?? null;
}

export async function GET(request: NextRequest) {
  const admin = await getAdminContext("registrations:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to view holiday calendars." }, { status: 403 });
  const year = request.nextUrl.searchParams.get("year");
  const filters = ["select=id,holiday_date,holiday_name,holiday_type,calendar_year,source_notification,created_at"];
  if (year) {
    if (!/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 9999) {
      return NextResponse.json({ error: "Choose a valid calendar year." }, { status: 400 });
    }
    filters.push(`calendar_year=eq.${year}`);
  }
  filters.push("order=holiday_date.asc", "limit=1000");
  const token = await adminToken();
  if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  try {
    const holidays = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/government_holidays?${filters.join("&")}`,
      { bearer: token },
    );
    return NextResponse.json({ holidays }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Holiday dates could not be loaded." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext("registrations:write");
    if (!admin) return NextResponse.json({ error: "You are not authorised to change the holiday calendar." }, { status: 403 });
    const token = await adminToken();
    if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });

    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      const year = Number(form.get("calendarYear"));
      const source = String(form.get("sourceNotification") ?? "").trim();
      if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".csv") || file.size > 2 * 1024 * 1024) {
        return NextResponse.json({ error: "Upload a CSV file no larger than 2 MB." }, { status: 400 });
      }
      if (!/^\d{4}$/.test(String(year)) || year < 2000 || year > 9999 ||
        source.length < 2 || source.length > 500 || form.get("confirmedOfficial") !== "on") {
        return NextResponse.json({ error: "Enter the year, the official DPAR notification reference, and confirm the list was checked against that official notification." }, { status: 400 });
      }
      let holidays: HolidayInput[];
      try {
        holidays = parseCsv(await file.text());
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "The CSV could not be read." }, { status: 400 });
      }
      if (holidays.some((holiday) => Number(holiday.holiday_date.slice(0, 4)) !== year)) {
        return NextResponse.json({ error: "Every CSV date must belong to the selected calendar year." }, { status: 400 });
      }
      const importedCount = await supabaseRequest<number>("/rest/v1/rpc/admin_import_government_holidays", {
        method: "POST",
        bearer: token,
        body: JSON.stringify({
          p_calendar_year: year,
          p_source_notification: source,
          p_holidays: holidays,
        }),
      });
      return NextResponse.json({ ok: true, importedCount });
    }

    const body = await request.json() as Record<string, unknown>;
    if (body.action === "delete") {
      if (typeof body.id !== "string" || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(body.id)) {
        return NextResponse.json({ error: "Choose a valid holiday entry." }, { status: 400 });
      }
      await supabaseRequest<boolean>("/rest/v1/rpc/admin_delete_government_holiday", {
        method: "POST",
        bearer: token,
        body: JSON.stringify({ p_holiday_id: body.id }),
      });
      return NextResponse.json({ ok: true });
    }
    const holidayDate = typeof body.holiday_date === "string" ? body.holiday_date : "";
    const holidayName = typeof body.holiday_name === "string" ? body.holiday_name.trim() : "";
    const holidayType = body.holiday_type;
    const source = typeof body.source_notification === "string" ? body.source_notification.trim() : "";
    const id = body.id === undefined ? null : body.id;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holidayDate) ||
      new Date(`${holidayDate}T00:00:00Z`).toISOString().slice(0, 10) !== holidayDate ||
      holidayName.length < 2 || holidayName.length > 200 ||
      !["general", "local_closure"].includes(String(holidayType)) ||
      source.length < 2 || source.length > 500 ||
      body.confirmedSource !== true ||
      (id !== null && (typeof id !== "string" || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(id)))) {
      return NextResponse.json({ error: "Provide a valid date, closure name, type and notification/source." }, { status: 400 });
    }
    const saved = await supabaseRequest<Array<Record<string, unknown>>>("/rest/v1/rpc/admin_upsert_government_holiday", {
      method: "POST",
      bearer: token,
      body: JSON.stringify({
        p_holiday_id: id,
        p_holiday_date: holidayDate,
        p_holiday_name: holidayName,
        p_holiday_type: holidayType,
        p_source_notification: source,
      }),
    });
    return NextResponse.json({ ok: true, holiday: saved[0] }, { status: id ? 200 : 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("NOT_AUTHORIZED")) {
      return NextResponse.json({ error: "You are not authorised to change the holiday calendar." }, { status: 403 });
    }
    if (error instanceof Error && error.message.includes("HOLIDAY_NOT_FOUND")) {
      return NextResponse.json({ error: "The holiday entry was not found." }, { status: 404 });
    }
    console.error("Government holiday calendar update failed.", error);
    return NextResponse.json({ error: "The holiday calendar could not be updated." }, { status: 503 });
  }
}

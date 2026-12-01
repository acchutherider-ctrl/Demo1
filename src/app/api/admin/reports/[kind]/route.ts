import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { getSupabaseCredentials, supabaseRequest } from "@/lib/supabase/rest";
import { createXlsxWorkbook } from "@/lib/xlsx";

type ReportRow = Record<string, unknown>;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ kind: string }> },
) {
  try {
    const admin = await getAdminContext("reports:export");
    if (!admin) return NextResponse.json({ error: "You are not authorised to export reports." }, { status: 403 });
    const token = (await cookies()).get("cvrg_session")?.value;
    if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
    const { kind } = await context.params;
    if (kind !== "visitors" && kind !== "vaccinations" && kind !== "appointments") {
      return NextResponse.json({ error: "Unknown report." }, { status: 404 });
    }
    const params = request.nextUrl.searchParams;
    const from = params.get("from");
    const to = params.get("to");
    const status = params.get("status");
    if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
      return NextResponse.json({ error: "Use valid dates for the report filter." }, { status: 400 });
    }

    let rows: ReportRow[];
    let headers: string[];
    if (kind === "appointments") {
      if (!from || !to || to < from ||
        (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 > 366) {
        return NextResponse.json({ error: "Appointment reports require a valid date range of no more than one year." }, { status: 400 });
      }
      rows = await supabaseRequest<ReportRow[]>("/rest/v1/rpc/admin_vaccination_month_report", {
        method: "POST",
        bearer: token,
        body: JSON.stringify({ p_from_date: from, p_to_date: to }),
      });
      headers = ["Registration number", "Patient name", "Mobile number", "Email", "Appointment date", "Session time", "Appointment status"];
    } else if (kind === "visitors") {
      const filters = ["select=event_at,path,approximate_country,approximate_state,approximate_city,device_category,browser_name,referral_source"];
      if (from) filters.push(`event_at=gte.${encodeURIComponent(`${from}T00:00:00Z`)}`);
      if (to) filters.push(`event_at=lt.${encodeURIComponent(`${to}T23:59:59.999Z`)}`);
      filters.push("order=event_at.desc", "limit=10000");
      rows = await supabaseRequest<ReportRow[]>(`/rest/v1/visitor_events?${filters.join("&")}`, { bearer: token });
      headers = ["Timestamp (UTC)", "Page", "Approx. country", "Approx. state", "Approx. city", "Device", "Browser", "Referral source"];
    } else {
      const filters = ["select=id,full_name,email,phone,status,terms_accepted,accepted_terms_count,consent_given,terms_version,consent_timestamp,created_at,appointments(status,vaccination_sessions(session_date,starts_at,ends_at))"];
      if (status && ["pending", "confirmed", "cancelled"].includes(status)) filters.push(`status=eq.${status}`);
      if (from) filters.push(`created_at=gte.${encodeURIComponent(`${from}T00:00:00Z`)}`);
      if (to) filters.push(`created_at=lt.${encodeURIComponent(`${to}T23:59:59.999Z`)}`);
      filters.push("order=created_at.desc", "limit=10000");
      rows = await supabaseRequest<ReportRow[]>(`/rest/v1/vaccination_registrations?${filters.join("&")}`, { bearer: token });
      headers = ["Registration reference", "Name", "Email", "Phone", "Status", "Terms accepted", "Accepted terms count", "Consent given", "Terms version", "Consent timestamp (UTC)", "Appointment date", "Appointment start", "Appointment end", "Created (UTC)"];
    }

    const dataRows = kind === "appointments"
      ? rows.map((row) => [
          row.registration_number, row.patient_name, row.mobile_number, row.email,
          row.appointment_date, row.session_time, row.appointment_status,
        ])
      : kind === "visitors"
      ? rows.map((row) => [
          row.event_at, row.path, row.approximate_country, row.approximate_state,
          row.approximate_city, row.device_category, row.browser_name, row.referral_source,
        ])
      : rows.map((row) => {
          const appointments = row.appointments as Array<Record<string, unknown>> | undefined;
          const appointment = appointments?.[0];
          const session = appointment?.vaccination_sessions as Record<string, unknown> | undefined;
          return [
            row.id, row.full_name, row.email, row.phone, row.status,
            row.terms_accepted, row.accepted_terms_count, row.consent_given, row.terms_version, row.consent_timestamp,
            session?.session_date, session?.starts_at, session?.ends_at, row.created_at,
          ];
        });

    const { url, serviceKey } = getSupabaseCredentials();
    const auditResponse = await fetch(`${url}/rest/v1/audit_logs`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        actor_id: admin.userId,
        action: "report.exported",
        entity_type: kind === "visitors" ? "visitor_events" : kind === "appointments" ? "vaccination_appointments" : "vaccination_registrations",
        after_data: { from, to, status, row_count: rows.length, fields: headers },
      }),
    });
    if (!auditResponse.ok) throw new Error("Report export audit log could not be written.");

    const file = kind === "visitors" ? "visitor-report.xlsx" : kind === "appointments" ? "yellow-fever-appointment-report.xlsx" : "yellow-fever-registration-report.xlsx";
    const workbook = createXlsxWorkbook(
      kind === "visitors" ? "Visitor events" : kind === "appointments" ? "Vaccination appointments" : "Vaccination registrations",
      headers,
      dataRows.map((row) => row.map((value) => value === null || value === undefined ? "" : String(value))),
    );
    return new NextResponse(new Uint8Array(workbook), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "The report could not be generated." }, { status: 503 });
  }
}

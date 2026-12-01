import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { cookies } from "next/headers";
import { requireSameOrigin } from "@/lib/security";
import { supabaseRequest } from "@/lib/supabase/rest";

export async function GET() {
  const admin = await getAdminContext("content:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to view website content." }, { status: 403 });
  const token = (await cookies()).get("cvrg_session")?.value;
  if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  try {
    const [pages, announcements] = await Promise.all([
      supabaseRequest<Array<Record<string, unknown>>>("/rest/v1/hospital_pages?select=id,slug,title,body,published,updated_at&order=slug.asc", { bearer: token }),
      supabaseRequest<Array<Record<string, unknown>>>("/rest/v1/announcements?select=id,title,body,starts_at,ends_at,published,updated_at&order=created_at.desc&limit=100", { bearer: token }),
    ]);
    return NextResponse.json({ pages, announcements });
  } catch {
    return NextResponse.json({ error: "Website content could not be loaded." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext("content:write");
    if (!admin) return NextResponse.json({ error: "You are not authorised to edit website content." }, { status: 403 });
    const input = await request.json() as { id?: unknown; kind?: unknown; title?: unknown; body?: unknown; published?: unknown; starts_at?: unknown; ends_at?: unknown };
    if (typeof input.id !== "string" || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(input.id) ||
      typeof input.title !== "string" || input.title.trim().length < 2 || input.title.length > 180 ||
      typeof input.published !== "boolean") {
      return NextResponse.json({ error: "Check the page title and content fields." }, { status: 400 });
    }
    const token = (await cookies()).get("cvrg_session")?.value;
    if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
    if (input.kind === "announcement") {
      if (typeof input.body !== "string" || input.body.trim().length < 2 || input.body.length > 10000 ||
        (input.starts_at !== null && input.starts_at !== undefined && (typeof input.starts_at !== "string" || Number.isNaN(Date.parse(input.starts_at)))) ||
        (input.ends_at !== null && input.ends_at !== undefined && (typeof input.ends_at !== "string" || Number.isNaN(Date.parse(input.ends_at))))) {
        return NextResponse.json({ error: "Check the announcement text and dates." }, { status: 400 });
      }
      if (input.starts_at && input.ends_at && Date.parse(String(input.ends_at)) <= Date.parse(String(input.starts_at))) {
        return NextResponse.json({ error: "Announcement end time must follow its start time." }, { status: 400 });
      }
      const updatedAnnouncement = await supabaseRequest<Array<Record<string, unknown>>>(
        `/rest/v1/announcements?id=eq.${encodeURIComponent(input.id)}&select=id,title,body,starts_at,ends_at,published,updated_at`,
        {
          method: "PATCH",
          bearer: token,
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            title: input.title.trim(),
            body: input.body.trim(),
            starts_at: input.starts_at || null,
            ends_at: input.ends_at || null,
            published: input.published,
            updated_at: new Date().toISOString(),
          }),
        },
      );
      if (!updatedAnnouncement.length) return NextResponse.json({ error: "Announcement not found or not editable." }, { status: 404 });
      return NextResponse.json({ ok: true, announcement: updatedAnnouncement[0] });
    }
    if (!input.body || typeof input.body !== "object" || JSON.stringify(input.body).length > 15000) {
      return NextResponse.json({ error: "Page content must be a JSON object under 15 KB." }, { status: 400 });
    }
    const updated = await supabaseRequest<Array<Record<string, unknown>>>(
      `/rest/v1/hospital_pages?id=eq.${encodeURIComponent(input.id)}&select=id,slug,title,body,published,updated_at`,
      {
        method: "PATCH",
        bearer: token,
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ title: input.title.trim(), body: input.body, published: input.published, updated_by: admin.userId, updated_at: new Date().toISOString() }),
      },
    );
    if (!updated.length) return NextResponse.json({ error: "Page not found or not editable." }, { status: 404 });
    return NextResponse.json({ ok: true, page: updated[0] });
  } catch {
    return NextResponse.json({ error: "Website content could not be saved." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireSameOrigin();
    const admin = await getAdminContext("content:write");
    if (!admin) return NextResponse.json({ error: "You are not authorised to create announcements." }, { status: 403 });
    const input = await request.json() as { title?: unknown; body?: unknown; starts_at?: unknown; ends_at?: unknown; published?: unknown };
    if (typeof input.title !== "string" || input.title.trim().length < 2 || input.title.length > 180 ||
      typeof input.body !== "string" || input.body.trim().length < 2 || input.body.length > 10000 ||
      typeof input.published !== "boolean" ||
      (input.starts_at !== null && input.starts_at !== undefined && (typeof input.starts_at !== "string" || Number.isNaN(Date.parse(input.starts_at)))) ||
      (input.ends_at !== null && input.ends_at !== undefined && (typeof input.ends_at !== "string" || Number.isNaN(Date.parse(input.ends_at))))) {
      return NextResponse.json({ error: "Check the announcement fields." }, { status: 400 });
    }
    if (input.starts_at && input.ends_at && Date.parse(String(input.ends_at)) <= Date.parse(String(input.starts_at))) {
      return NextResponse.json({ error: "Announcement end time must follow its start time." }, { status: 400 });
    }
    const token = (await cookies()).get("cvrg_session")?.value;
    if (!token) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
    const created = await supabaseRequest<Array<Record<string, unknown>>>("/rest/v1/announcements?select=id,title,body,starts_at,ends_at,published", {
      method: "POST",
      bearer: token,
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        title: input.title.trim(), body: input.body.trim(),
        starts_at: input.starts_at || null, ends_at: input.ends_at || null,
        published: input.published, created_by: admin.userId,
      }),
    });
    return NextResponse.json({ ok: true, announcement: created[0] }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Announcement could not be created." }, { status: 503 });
  }
}

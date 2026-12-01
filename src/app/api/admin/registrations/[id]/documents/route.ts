import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/authz";
import { getSupabaseCredentials, supabaseRequest } from "@/lib/supabase/rest";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getAdminContext("registrations:read");
  if (!admin) return NextResponse.json({ error: "You are not authorised to access registration documents." }, { status: 403 });
  const { id } = await context.params;
  if (!/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid registration reference." }, { status: 400 });
  }
  try {
    const documents = await supabaseRequest<Array<{
      id: string;
      object_path: string;
      original_filename: string;
      mime_type: string;
    }>>(
      `/rest/v1/uploaded_documents?select=id,object_path,original_filename,mime_type&registration_id=eq.${encodeURIComponent(id)}&order=created_at.asc`,
      { serviceRole: true },
    );
    const { url, serviceKey } = getSupabaseCredentials();
    const signed = await Promise.all(documents.map(async (document) => {
      const response = await fetch(
        `${url}/storage/v1/object/sign/vaccination-documents/${document.object_path
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`,
        {
          method: "POST",
          headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ expiresIn: 60, download: document.original_filename }),
        },
      );
      if (!response.ok) throw new Error("Could not sign private document.");
      const result = await response.json() as { signedURL?: string };
      return {
        id: document.id,
        filename: document.original_filename,
        mimeType: document.mime_type,
        url: result.signedURL?.startsWith("http")
          ? result.signedURL
          : `${url}/storage/v1${result.signedURL ?? ""}`,
      };
    }));
    await supabaseRequest("/rest/v1/audit_logs", {
      method: "POST",
      serviceRole: true,
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        actor_id: admin.userId,
        action: "registration.documents_accessed",
        entity_type: "vaccination_registration",
        entity_id: id,
        after_data: { document_count: signed.length },
      }),
    });
    return NextResponse.json({ documents: signed }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Private documents could not be opened." }, { status: 503 });
  }
}

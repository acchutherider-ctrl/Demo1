import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, requireSameOrigin, RequestError } from "@/lib/security";
import { isSupabaseConfigured, supabaseRequest } from "@/lib/supabase/rest";
import { isDemoMode, verifyDemoCredentials, createDemoToken } from "@/lib/demo-auth";

export async function POST(request: NextRequest) {
  try {
    await requireSameOrigin();
    await enforceRateLimit("admin-login", 8, 900);

    const body = await request.json() as { email?: unknown; password?: unknown };
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 1 || password.length > 200) {
      return NextResponse.json({ error: "Enter a valid email address and password." }, { status: 400 });
    }

    // ── Demo-mode login (no Supabase required) ──────────────
    if (!isSupabaseConfigured() && isDemoMode()) {
      if (!verifyDemoCredentials(email, password)) {
        return NextResponse.json(
          { error: "Sign in failed. Check your credentials and try again." },
          { status: 401 },
        );
      }
      const token = createDemoToken(email);
      const response = NextResponse.json({ ok: true });
      response.cookies.set("cvrg_session", token, {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/",
        maxAge: 3600,
      });
      return response;
    }

    // ── Supabase required but not configured ────────────────
    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        { error: "Staff sign-in is not configured yet. Connect the hospital-approved Supabase project and provision an authorised staff account before using admin login." },
        { status: 503 },
      );
    }

    // ── Standard Supabase login ─────────────────────────────
    const result = await supabaseRequest<{
      access_token: string;
      expires_in: number;
      user: { id: string; email?: string };
    }>("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    const sessionUser = await supabaseRequest<Array<{ id: string }>>(
      `/rest/v1/profiles?select=id&id=eq.${encodeURIComponent(result.user.id)}&limit=1`,
      { bearer: result.access_token },
    );
    if (!sessionUser.length) {
      return NextResponse.json({ error: "This account does not have hospital staff access." }, { status: 403 });
    }

    const response = NextResponse.json({ ok: true });
    response.cookies.set("cvrg_session", result.access_token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.min(result.expires_in, 60 * 60),
    });
    return response;
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Sign in failed. Check your credentials and try again." }, { status: 401 });
  }
}

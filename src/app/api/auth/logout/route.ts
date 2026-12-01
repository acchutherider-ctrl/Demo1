import { NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/security";

export async function POST() {
  try {
    await requireSameOrigin();
  } catch {
    return NextResponse.json({ error: "The request origin could not be verified." }, { status: 403 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set("cvrg_session", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

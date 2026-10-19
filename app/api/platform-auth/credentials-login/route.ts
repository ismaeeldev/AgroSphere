import { NextRequest, NextResponse } from "next/server";
import { platformCredentialsLogin } from "@/lib/auth/platform-credentials";
import { platformSessionCookie } from "@/lib/auth/platform-auth";

// Platform (admin.agrosphere.com) credentials login — see lib/auth/platform-auth.ts for why this
// exists as a plain route instead of NextAuth's built-in Credentials provider flow.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email : undefined;
  const password = typeof body?.password === "string" ? body.password : undefined;

  if (!email || !password) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }

  const result = await platformCredentialsLogin(email, password);
  if (!result.ok) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(platformSessionCookie.name, result.sessionToken, {
    ...platformSessionCookie.options,
    expires: result.expires,
  });
  return response;
}

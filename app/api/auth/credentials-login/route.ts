import { NextRequest, NextResponse } from "next/server";
import { tenantCredentialsLogin } from "@/lib/auth/tenant-credentials";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";

// Tenant-scoped (storefront/dashboard) credentials login — see lib/auth/tenant-auth.ts for why
// this exists as a plain route instead of NextAuth's built-in Credentials provider flow.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email : undefined;
  const password = typeof body?.password === "string" ? body.password : undefined;
  const tenantId = typeof body?.tenantId === "string" ? body.tenantId : undefined;

  if (!email || !password || !tenantId) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }

  const result = await tenantCredentialsLogin(email, password, tenantId);
  if (!result.ok) {
    // Deliberately generic — never reveals whether the email exists on this tenant, on a
    // different tenant, or at all (SRS's cross-tenant-information-leak-proof requirement, same
    // discipline Module 7.5's later login UI must follow).
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(tenantSessionCookie.name, result.sessionToken, {
    ...tenantSessionCookie.options,
    expires: result.expires,
  });
  return response;
}

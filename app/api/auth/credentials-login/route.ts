import { NextRequest, NextResponse } from "next/server";
import { tenantCredentialsLogin } from "@/lib/auth/tenant-credentials";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";

// Tenant-scoped (storefront/dashboard) credentials login — see lib/auth/tenant-auth.ts for why
// this exists as a plain route instead of NextAuth's built-in Credentials provider flow.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email : undefined;
  const password = typeof body?.password === "string" ? body.password : undefined;
  // Tenant is resolved from proxy.ts's own subdomain resolution (x-tenant-id), never trusted from
  // the request body — the dashboard login page (app/(dashboard)/dashboard/login/page.tsx) only
  // ever posts email/password, and every other dashboard API route in this project derives tenant
  // the same way (see app/api/dashboard/staff/*). A client-supplied tenantId would also let a
  // visitor on tenant A's subdomain attempt to authenticate against tenant B's user pool. Found
  // while testing Module 6.2 (the dashboard login route a real tenant_owner session depends on).
  const tenantId = req.headers.get("x-tenant-id") ?? undefined;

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
  // Module 6.2 (SRS 3.2) — short-lived marker read EXACTLY ONCE by the dashboard-home Server
  // Component to decide whether to force-redirect to /dashboard/setup on first login. 5s maxAge
  // is deliberately short: this is not a "remember to show setup" flag (that's
  // setupChecklistDismissedAt's job) — it only needs to survive the one redirect from the login
  // page to the first /dashboard render. The dashboard page never re-sets this cookie, so it
  // naturally expires and subsequent /dashboard visits in the same session never redirect again.
  response.cookies.set("dashboardJustLoggedIn", "1", {
    httpOnly: true,
    sameSite: "lax",
    // Same NODE_ENV-gated pattern as tenantSessionCookie (lib/auth/tenant-auth.ts) — see that
    // file's comment for why a hardcoded `secure: true` breaks local dev entirely.
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 5,
  });
  return response;
}

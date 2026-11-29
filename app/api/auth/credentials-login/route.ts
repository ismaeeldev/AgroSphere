import { NextRequest, NextResponse } from "next/server";
import { tenantCredentialsLogin } from "@/lib/auth/tenant-credentials";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { clientIp } from "@/lib/rate-limit/ip";
import { runLoginAttempt } from "@/lib/rate-limit/login-guard";
import { writeAuthEvent } from "@/lib/audit/auth-events";
import { withErrorHandling } from "@/lib/with-error-handling";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { normalizeEmail } from "@/lib/storefront/customer-api";

// Tenant-scoped (storefront/dashboard) credentials login — see lib/auth/tenant-auth.ts for why
// this exists as a plain route instead of NextAuth's built-in Credentials provider flow.
async function POSTImpl(req: NextRequest) {
  const body = await req.json().catch(() => null);
  // Same normalisation as customer login/signup and staff invites (stored trimmed + lower-cased); null on junk (NUL etc.).
  const email = normalizeEmail(body?.email) ?? undefined;
  // Same 200-char ceiling as the storefront login: no multi-MB password through bcrypt / the limiter keys.
  const password = typeof body?.password === "string" && body.password.length <= 200 ? body.password : undefined;
  // Tenant is resolved from proxy.ts's own subdomain resolution (x-tenant-id), never trusted from
  // the request body — the dashboard login page (app/(dashboard)/dashboard/login/page.tsx) only
  // ever posts email/password, and every other dashboard API route in this project derives tenant
  // the same way (see app/api/dashboard/staff/*). A client-supplied tenantId would also let a
  // visitor on tenant A's subdomain attempt to authenticate against tenant B's user pool. Found
  // while testing Module 6.2 (the dashboard login route a real tenant_owner session depends on).
  const tenantId = req.headers.get("x-tenant-id") ?? undefined;

  if (!email || !password || !tenantId) {
    return NextResponse.json({ error: "Invalid credentials", message: "Invalid credentials", retryable: false }, { status: 400 });
  }

  // Module 14.1: per-IP ceiling + per-account+IP progressive backoff (429 before the password is evaluated).
  let result = { ok: false } as Awaited<ReturnType<typeof tenantCredentialsLogin>>;
  const guarded = await runLoginAttempt("tenant", `${tenantId}:${email}`, clientIp(req.headers), async () => {
    result = await tenantCredentialsLogin(email, password, tenantId);
    return result.ok;
  });
  if ("throttled" in guarded) {
    await writeAuthEvent({ event: "login_locked_out", scope: "tenant", tenantId, email });
    return guarded.throttled as NextResponse;
  }
  if (!result.ok) {
    await writeAuthEvent({ event: "login_failed", scope: "tenant", tenantId, email });
    // Deliberately generic — never reveals whether the email exists on this tenant, on a
    // different tenant, or at all (SRS's cross-tenant-information-leak-proof requirement, same
    // discipline Module 7.5's later login UI must follow).
    return NextResponse.json({ error: "Invalid credentials", message: "Invalid credentials", retryable: false }, { status: 401 });
  }

  await writeAuthEvent({ event: "login_success", scope: "tenant", tenantId, email });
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
    maxAge: 60,
  });
  return response;
}

// Origin is verified before any credential work (login CSRF); the dashboard login page and the deploy smoke both send it.
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, POSTImpl));

import { NextRequest, NextResponse } from "next/server";
import { tenantCredentialsLogin } from "@/lib/auth/tenant-credentials";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { clientIp } from "@/lib/rate-limit/ip";
import { runLoginAttempt } from "@/lib/rate-limit/login-guard";
import {
  apiError,
  INVALID_LOGIN_MESSAGE,
  normalizeEmail,
  resolveCustomerApiTenant,
  setTenantSessionCookie,
} from "@/lib/storefront/customer-api";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 7.5 (SRS 4.1) — Storefront CUSTOMER login.
//
// NOT NextAuth's signIn("credentials") — no Credentials provider exists in this project: Auth.js's
// Credentials provider is incompatible with `session.strategy: "database"` (see
// lib/auth/tenant-auth.ts's header comment and docs/PROJECT-STATE.md's Module 7.5 decision entry).
// Same mechanism as the Dashboard's app/api/auth/credentials-login/route.ts — the SAME
// tenantCredentialsLogin primitive creates the real database Session row — but a separate route
// because the Storefront needs: (1) customers-only admission, (2) no Dashboard side effects (that
// route sets the 5s `dashboardJustLoggedIn` first-login marker), (3) CSRF Origin verification.
//
// The cart merge is deliberately NOT done here: the login page awaits POST /api/customer/cart/merge
// right after this succeeds and only THEN hard-navigates (see app/(storefront)/login/page.tsx).
//
// EVERY failure — unknown email, wrong password, an account that exists only on ANOTHER tenant, a
// staff (non-customer) account, a blocked store — returns the byte-identical 401 body below.

async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  const password = typeof body?.password === "string" ? body.password : null;

  const invalid = () => apiError(401, "invalid_credentials", INVALID_LOGIN_MESSAGE);
  if (!email || !password || password.length > 200) return invalid();

  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return invalid();

  // Module 14.1: per-IP ceiling + per-account+IP progressive backoff (429 before the password is evaluated).
  let result = { ok: false } as Awaited<ReturnType<typeof tenantCredentialsLogin>>;
  const guarded = await runLoginAttempt("customer", `${tenant.tenantId}:${email}`, clientIp(req.headers), async () => {
    result = await tenantCredentialsLogin(email, password, tenant.tenantId, { customersOnly: true });
    return result.ok;
  });
  if ("throttled" in guarded) return guarded.throttled as NextResponse;
  if (!result.ok) return invalid();

  const res = NextResponse.json({ ok: true });
  setTenantSessionCookie(res, result);
  return res;
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

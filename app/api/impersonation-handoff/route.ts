import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashSessionToken } from "@/lib/auth/session-token";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { createHash } from "node:crypto";
import { limit } from "@/lib/rate-limit/limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 5.4 — the cookie-setting half of a two-host handoff. The impersonate launch route
// (app/api/super-admin/tenants/[id]/impersonate/route.ts) runs on admin.{ROOT_DOMAIN} and
// creates a real Session row, but a Set-Cookie on THAT response can only ever land on
// admin.{ROOT_DOMAIN} itself — cookies are host-scoped, and the launch route deliberately sets no
// `domain` (SRS 5.1.4 explicitly prohibits a shared cross-subdomain cookie). The admin's browser
// needs that Session row's token to become a cookie on {subdomain}.{ROOT_DOMAIN} instead — a
// genuinely different host. This route is reached via the launch dialog's own cross-host redirect
// (not a fetch, so this request naturally carries no Origin match for any CSRF check to validate
// against — that's expected for a cross-origin GET navigation, not a gap: the actual security
// here is that the token is single-use (atomically consumed below via Redis, memory fallback) and
// lives in the URL for exactly one redirect hop before this route 302s it away.
async function GETImpl(req: NextRequest) {
  // Build redirects from the Host the browser actually used (the tenant subdomain). `req.url` can resolve to the server's bind
  // host (localhost:3000), which would drop the tenant host and strand the impersonator on the wrong site without the cookie.
  const origin = `${req.nextUrl.protocol}//${req.headers.get("host") ?? req.nextUrl.host}`;
  const hardenHeaders = (res: NextResponse) => {
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  };
  const toLogin = () => hardenHeaders(NextResponse.redirect(new URL("/dashboard/login", origin)));
  const token = req.nextUrl.searchParams.get("token");
  if (!token) {
    return toLogin();
  }

  // Session has no RLS (plain infra table) — a direct read is correct and safe. Verifies the
  // token genuinely corresponds to a live, non-expired, impersonation-flagged Session row before
  // ever setting it as this host's cookie — a stale or forged value lands the browser on the
  // ordinary tenant login page instead, never a half-authenticated state.
  const session = await prisma.session.findUnique({
    where: { sessionToken: hashSessionToken(token) },
    select: { expires: true, isImpersonation: true, impersonationTenantId: true },
  });
  if (!session || !session.isImpersonation || !session.impersonationTenantId || session.expires <= new Date()) {
    return toLogin();
  }

  // Bind the handoff to the tenant host: the token only works on the impersonated tenant's own subdomain.
  const rootHost = (process.env.ROOT_DOMAIN ?? "localhost:3000").split(":")[0].toLowerCase();
  const reqHost = (req.headers.get("host") ?? req.nextUrl.host).split(":")[0].toLowerCase();
  const subdomain = reqHost.endsWith(`.${rootHost}`) ? reqHost.slice(0, -(rootHost.length + 1)) : null;
  if (!subdomain || subdomain.includes(".")) return toLogin();
  const hostTenant = await prisma.tenant.findUnique({ where: { subdomain }, select: { id: true } });
  if (!hostTenant || hostTenant.id !== session.impersonationTenantId) return toLogin();

  // Single-use: atomically consume the handoff token (Redis INCR is atomic; first hit wins, TTL = the 30-minute session
  // lifetime). A replay of the same URL (history, referrer leak, log scrape) lands on the login page. Upstash outage
  // DENIES the handoff in production (fail closed, SECURITY-REVIEW L-5); local dev without Upstash uses a per-process counter.
  const consumed = await limit({
    prefix: "ratelimit:impersonation-handoff",
    key: createHash("sha256").update(token).digest("hex"),
    limit: 1,
    windowSec: 1800,
    // SECURITY-REVIEW L-5: single-use must never degrade to a per-instance counter in production (no DB table exists for it): deny the
    // handoff when Redis is down (the admin simply re-launches). Local dev without Upstash keeps the in-process counter.
    onError: process.env.NODE_ENV === "production" ? "closed" : "memory",
    logTag: "impersonation-handoff",
  });
  if (!consumed.success) return toLogin();

  const res = hardenHeaders(NextResponse.redirect(new URL("/dashboard", origin)));
  res.cookies.set(tenantSessionCookie.name, token, {
    ...tenantSessionCookie.options,
    expires: session.expires,
  });
  return res;
}

export const GET = withErrorHandling(GETImpl);

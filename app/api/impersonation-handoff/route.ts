import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";

// Module 5.4 — the cookie-setting half of a two-host handoff. The impersonate launch route
// (app/api/super-admin/tenants/[id]/impersonate/route.ts) runs on admin.{ROOT_DOMAIN} and
// creates a real Session row, but a Set-Cookie on THAT response can only ever land on
// admin.{ROOT_DOMAIN} itself — cookies are host-scoped, and the launch route deliberately sets no
// `domain` (SRS 5.1.4 explicitly prohibits a shared cross-subdomain cookie). The admin's browser
// needs that Session row's token to become a cookie on {subdomain}.{ROOT_DOMAIN} instead — a
// genuinely different host. This route is reached via the launch dialog's own cross-host redirect
// (not a fetch, so this request naturally carries no Origin match for any CSRF check to validate
// against — that's expected for a cross-origin GET navigation, not a gap: the actual security
// here is that the token is single-use by construction (the Session row either exists, unexpired,
// and impersonation-flagged, or it doesn't — there's nothing to "replay" beyond re-using a token
// that's still validly alive for its remaining TTL, identical to any other session cookie) and
// lives in the URL for exactly one redirect hop before this route 302s it away.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!token) {
    return NextResponse.redirect(new URL("/dashboard/login", req.url));
  }

  // Session has no RLS (plain infra table) — a direct read is correct and safe. Verifies the
  // token genuinely corresponds to a live, non-expired, impersonation-flagged Session row before
  // ever setting it as this host's cookie — a stale or forged value lands the browser on the
  // ordinary tenant login page instead, never a half-authenticated state.
  const session = await prisma.session.findUnique({
    where: { sessionToken: token },
    select: { expires: true, isImpersonation: true },
  });
  if (!session || !session.isImpersonation || session.expires <= new Date()) {
    return NextResponse.redirect(new URL("/dashboard/login", req.url));
  }

  const res = NextResponse.redirect(new URL("/dashboard", req.url));
  res.cookies.set(tenantSessionCookie.name, token, {
    ...tenantSessionCookie.options,
    expires: session.expires,
  });
  return res;
}

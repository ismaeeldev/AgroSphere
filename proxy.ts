import { NextRequest, NextResponse } from "next/server";
import { getCachedTenant } from "@/lib/tenant-cache";
import { isSuspendedTenantExemptPath } from "@/lib/suspended-tenant-exemptions";
import { commitAnonymousIdForProxy, isAnonymousIdPath, prepareAnonymousIdForProxy } from "@/lib/guest-identity";

// SRS 5.1.1's exact 7-step tenant-resolution pipeline, executed fresh on every request. This is
// the single piece of code that decides which of the four interfaces is being served and which
// tenant (if any) is in context — runs BEFORE auth guards (Module 3.3) and before redirect logic
// (Module 3.5).
//
// ROOT_DOMAIN / PLATFORM_HOST are env-driven rather than hardcoded "agrosphere.com" so local dev
// (localhost) and any future staging domain (Module 15.1) work without editing this file.
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";
const PLATFORM_HOST = process.env.PLATFORM_HOST ?? `admin.${ROOT_DOMAIN}`;

function extractSubdomain(host: string): string | null {
  // Step 4's "extract subdomain" — normalized: lowercase (a real browser/client can send
  // `BAYER.agrosphere.com`) and a trailing dot stripped (`bayer.agrosphere.com.` is a valid DNS
  // variation some clients send) — both confirmed as real cases this sub-module's own testing
  // prompt calls out, not theoretical.
  const normalized = host.toLowerCase().replace(/\.$/, "");
  const rootParts = ROOT_DOMAIN.split(".");
  const hostParts = normalized.split(".");
  if (hostParts.length <= rootParts.length) return null;
  if (!normalized.endsWith(ROOT_DOMAIN)) return null;
  return hostParts.slice(0, hostParts.length - rootParts.length).join(".");
}

// x-pathname / x-tenant-id / x-tenant-subdomain are TRUSTED downstream (layouts' auth-exemption
// checks, the CSRF Origin resolver, every /api/dashboard/* guard call) — so they must only ever
// carry values THIS file set. Previously only the tenant-subdomain branch (and x-pathname on the
// platform branch) overwrote them; on the root domain a client-supplied `x-pathname:
// /dashboard/login` passed straight through and made app/(dashboard)/layout.tsx skip its entire
// guard (Module 6.1 final audit). Every branch now starts from a sanitized copy.
function sanitizedHeaders(req: NextRequest, pathname: string): Headers {
  const h = new Headers(req.headers);
  h.delete("x-tenant-id");
  h.delete("x-tenant-subdomain");
  h.set("x-pathname", pathname);
  return h;
}

export async function proxy(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").toLowerCase().replace(/\.$/, "");
  const { pathname } = req.nextUrl;

  // Step 2: root domain, no subdomain.
  if (host === ROOT_DOMAIN) {
    if (pathname === "/super-admin" || pathname.startsWith("/super-admin/")) {
      // Per this sub-module's resolved reading of SRS 5.1.1 step 2's "canonical" wording: ALWAYS
      // the bare login path, discarding any sub-path/query string — never a preserved deep link.
      const url = req.nextUrl.clone();
      url.protocol = req.nextUrl.protocol;
      url.host = PLATFORM_HOST;
      url.pathname = "/super-admin/login";
      url.search = "";
      return NextResponse.redirect(url, 302);
    }
    // Rewrite `/` to the marketing site's current placeholder location — resolves the
    // (storefront)/(marketing) route-group collision at `/` (both groups' page.tsx compete for
    // the same literal path; this is the hostname-based disambiguation PROJECT-STATE.md's
    // Module 1.4 entry flagged as unresolvable until this middleware existed). The URL bar stays
    // on `/`; only the internally-rendered route changes.
    if (pathname === "/") {
      const url = req.nextUrl.clone();
      url.pathname = "/marketing-preview";
      return NextResponse.rewrite(url, { request: { headers: sanitizedHeaders(req, pathname) } });
    }
    return NextResponse.next({ request: { headers: sanitizedHeaders(req, pathname) } });
  }

  // Step 3: platform host — route into Super Admin exclusively, no tenant context.
  if (host === PLATFORM_HOST) {
    // Module 5.1's (platform) layout needs to know its own request path to avoid a redirect loop
    // on /super-admin/mfa-setup (the MFA-required guard redirect target must not redirect to
    // itself) — Next.js's Server Component headers() has no built-in pathname accessor, so this
    // is threaded through as a plain request header, the same mechanism proxy.ts already uses to
    // pass tenant context (x-tenant-id/x-tenant-subdomain) downstream in step 7 below.
    return NextResponse.next({ request: { headers: sanitizedHeaders(req, pathname) } });
  }

  // Step 4: extract + resolve subdomain via cache.
  const subdomain = extractSubdomain(host);
  if (!subdomain) {
    // Host doesn't match the root domain or any recognized subdomain shape at all (e.g. a
    // request with a completely unrelated Host header) — treat the same as an unknown tenant.
    const url = req.nextUrl.clone();
    url.pathname = "/tenant-not-found";
    url.search = "?subdomain=" + encodeURIComponent(host);
    const res = NextResponse.rewrite(url, { status: 404 });
    res.cookies.delete("agrosphere.tenant-session-token");
    return res;
  }

  // Module 7.1 Pass IV (item 16): tenant resolution itself failing (Postgres unreachable after
  // getCachedTenant's Redis fallback) must not surface as a crash or as "No such company" for a
  // store that exists. Serve the neutral, chrome-free "temporarily unavailable" page (accurate
  // copy for an outage) with a 503 so crawlers/monitors see a transient failure.
  let tenant: Awaited<ReturnType<typeof getCachedTenant>>;
  try {
    tenant = await getCachedTenant(subdomain);
  } catch (err) {
    console.error("[proxy] tenant resolution failed", err);
    const url = req.nextUrl.clone();
    url.pathname = "/tenant-suspended";
    url.search = "";
    const res = NextResponse.rewrite(url, { status: 503 });
    res.headers.set("Retry-After", "30");
    return res;
  }

  // Step 5: unknown subdomain.
  if (!tenant) {
    const url = req.nextUrl.clone();
    url.pathname = "/tenant-not-found";
    url.search = "?subdomain=" + encodeURIComponent(subdomain);
    // Module 7.1 Pass II item 5: a real 404 status, not a soft-404 200 — the "No such company"
    // page itself is unchanged, but crawlers/monitors now see the subdomain genuinely doesn't exist.
    const res = NextResponse.rewrite(url, { status: 404 });
    // Actually clear the cookie via an expired Set-Cookie, not just skip setting a new one.
    res.cookies.set("agrosphere.tenant-session-token", "", { expires: new Date(0), path: "/" });
    return res;
  }

  // Step 6: suspended tenant, non-exempt path.
  if (tenant.status === "suspended" && !isSuspendedTenantExemptPath(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = "/tenant-suspended";
    url.search = "";
    return NextResponse.rewrite(url);
  }

  // Step 7: known + active (or suspended-but-exempt) subdomain — attach tenantId to request
  // context for the REST OF THIS PIPELINE ONLY, via a request header. Downstream route
  // handlers/server components MUST re-derive tenantId from the verified session independently
  // (SRS 5.1.5's defense-in-depth principle) — this header is never treated as authoritative by
  // anything past this middleware.
  const requestHeaders = sanitizedHeaders(req, pathname);
  requestHeaders.set("x-tenant-id", tenant.tenantId);
  requestHeaders.set("x-tenant-subdomain", subdomain);
  // Same mechanism as the platform-host branch above (Module 5.1) — the (dashboard) layout guard
  // (app/(dashboard)/layout.tsx) reads this to exempt /dashboard/login and /dashboard/403 from the
  // auth guard. Without it, an unauthenticated visit to /dashboard/login on a tenant subdomain
  // read pathname as "", never matched the exemption, hit the guard's own
  // unauthenticated->redirect("/dashboard/login"), and looped against itself (confirmed via a real
  // curl request: HTTP 307 Location: /dashboard/login, repeating). Found while testing Module 6.2.
  requestHeaders.set("x-pathname", pathname);

  // Module 7.4 — the canonical guest-identity cookie (lib/guest-identity.ts), set on the FIRST
  // Storefront request if absent/invalid. Injected into the forwarded request too, so this very
  // request's server components already see a stable anonymousId (a guest's first render and
  // their first Add to Cart resolve to the same identity). Never on /dashboard or /api.
  if (isAnonymousIdPath(pathname)) {
    const anon = prepareAnonymousIdForProxy(req, requestHeaders);
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    commitAnonymousIdForProxy(res, anon);
    return res;
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: [
    // Per SRS 5.1.7: exclude static assets, /api/webhooks/* (Stripe signature-verified, must
    // never be redirected/maintenance-paged — no real route exists yet, Module 8 builds it, but
    // the exclusion is correctly present now as a forward-looking measure), and NextAuth's actual
    // internal catch-all endpoints (/api/auth/session, /api/auth/csrf, /api/auth/providers,
    // /api/auth/callback/*, /api/auth/signin/*, /api/auth/signout — everything app/api/auth/
    // [...nextauth]/route.ts serves) — those alone must never be intercepted by tenant-resolution
    // logic. The SIBLING custom routes directly under api/auth/ (credentials-login,
    // reset-password/*) are this app's OWN handlers, not NextAuth internals, and DO need
    // x-tenant-id — the previous blanket "api/auth" exclusion made
    // api/auth/credentials-login/route.ts always receive tenantId: undefined on every tenant
    // subdomain (confirmed directly: real dashboard login always 400'd). This scoped-down pattern
    // only excludes NextAuth's known endpoint names, not the whole api/auth/* tree. Found while
    // testing Module 6.2, whose test journeys require a real tenant_owner login.
    "/((?!_next/static|_next/image|favicon.ico|api/webhooks|api/auth/(?:session|csrf|providers|callback|signin|signout|error|verify-request)|api/platform-auth|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)$).*)",
  ],
};

import { NextRequest, NextResponse } from "next/server";
import { hasMalformedPercentEncoding } from "@/lib/storefront/malformed-path";
import { isPlatformOnlyApiPath } from "@/lib/platform-only-api";
import { edgeThrottle } from "@/lib/rate-limit/edge-proxy";
import { getCachedTenant, getCachedTenantByDomain } from "@/lib/tenant-cache";
import { isSuspendedTenantExemptPath } from "@/lib/suspended-tenant-exemptions";
import { buildCspHeader, cspHeaderName, detectInterface, generateNonce } from "@/lib/csp";
import { allowEditorFraming, isEditorShellPath } from "@/lib/cms/editor-framing";
import { verifyEditorTokenEdge } from "@/lib/cms/editor-token-edge";
import { EDITOR_CANVAS_HEADER } from "@/lib/cms/edit-mode-header";
import { commitAnonymousIdForProxy, isAnonymousIdPath, prepareAnonymousIdForProxy } from "@/lib/guest-identity";

// SRS 5.1.1's exact 7-step tenant-resolution pipeline, executed fresh on every request. This is
// the single piece of code that decides which of the four interfaces is being served and which
// tenant (if any) is in context — runs BEFORE auth guards (Module 3.3) and before redirect logic
// (Module 3.5).
//
// ROOT_DOMAIN / PLATFORM_HOST are env-driven rather than hardcoded "agrosphere.com" so local dev
// (localhost) and any future staging domain (Module 15.1) work without editing this file.
// Module 15.2: env values are normalised like the Host header (lowercase, no scheme, no trailing dot/slash) so a pasted `https://AgroSphere.com/` still matches.
const normalizeEnvHost = (v: string) => v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "").replace(/\.(?=(:\d+)?$)/, "");
const ROOT_DOMAIN = normalizeEnvHost(process.env.ROOT_DOMAIN ?? "localhost:3000");
const PLATFORM_HOST = normalizeEnvHost(process.env.PLATFORM_HOST ?? `admin.${ROOT_DOMAIN}`);
// Module 15.2: a client may legally send an explicit default port (`Host: agrosphere.com:443`); strip it unless ROOT_DOMAIN itself pins a port (local dev).
const ROOT_HAS_PORT = /:\d+$/.test(ROOT_DOMAIN);
function normalizeHost(raw: string | null): string {
  const h = (raw ?? "").toLowerCase().replace(/\.(?=(:\d+)?$)/, "");
  return ROOT_HAS_PORT ? h : h.replace(/:(443|80)$/, "");
}

function extractSubdomain(host: string): string | null {
  // Step 4's "extract subdomain" — normalized: lowercase (a real browser/client can send
  // `BAYER.agrosphere.com`) and a trailing dot stripped (`bayer.agrosphere.com.` is a valid DNS
  // variation some clients send) — both confirmed as real cases this sub-module's own testing
  // prompt calls out, not theoretical.
  const normalized = host.toLowerCase().replace(/\.(?=(:\d+)?$)/, "");
  const rootParts = ROOT_DOMAIN.split(".");
  const hostParts = normalized.split(".");
  if (hostParts.length <= rootParts.length) return null;
  // Dot-boundary match: `demo.evilagrosphere.com` shares the root's SUFFIX but is a different registrable domain.
  if (!normalized.endsWith(`.${ROOT_DOMAIN}`)) return null;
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
  h.delete("x-tenant-custom-domain"); // SD-443: server-set only
  // SRS 5.1.5 bullet 3: never forward Next's internal middleware-recursion header from client input (CVE-2025-29927 class).
  h.delete("x-middleware-subrequest");
  h.delete(EDITOR_CANVAS_HEADER); // 17.3 step 2: trusted, proxy-set only (see resolveRequest step 7)
  h.set("x-pathname", pathname);
  h.set("x-search", req.nextUrl.search); // query string of THIS request (login returnTo keeps it); always server-set, never client-supplied
  // Module 14.3: one server-generated request id per request (never client-supplied) for structured-log correlation;
  // lib/logger.ts and 14.2's withErrorHandling both read it, so a log line and an error report share the same id.
  h.set("x-request-id", crypto.randomUUID());
  return h;
}

async function isEditorCanvasRequest(req: NextRequest, tenant: { tenantId: string; liveEditorDisabled?: boolean }): Promise<boolean> {
  if (req.nextUrl.searchParams.get("__edit") !== "1") return false;
  const tok = await verifyEditorTokenEdge(req.cookies.get("agrosphere_editor_token")?.value);
  return allowEditorFraming({
    method: req.method,
    pathname: req.nextUrl.pathname,
    editParam: req.nextUrl.searchParams.get("__edit"),
    secFetchDest: req.headers.get("sec-fetch-dest"),
    secFetchSite: req.headers.get("sec-fetch-site"),
    tokenTenantId: tok?.tenantId ?? null,
    tenantId: tenant.tenantId,
    tenantDisabled: tenant.liveEditorDisabled,
    envDisabled: process.env.LIVE_EDITOR_DISABLED,
  });
}

async function resolveRequest(req: NextRequest, ctx: { tenant?: { tenantId: string; liveEditorDisabled?: boolean }; editorFrame?: boolean } = {}) {
  const host = normalizeHost(req.headers.get("host"));
  const { pathname } = req.nextUrl;

  if (host !== PLATFORM_HOST && isPlatformOnlyApiPath(pathname)) {
    return NextResponse.json({ error: "not_found", message: "Not found.", retryable: false }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  // Step 2: root domain, no subdomain.
  if (host === ROOT_DOMAIN) {
    const limited = await edgeThrottle(req, host); // Module 14.1 general abuse throttle (fails open)
    if (limited) return limited;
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
    const limited = await edgeThrottle(req, host); // Module 14.1
    if (limited) return limited;
    // Bare platform host has no page of its own (would 404): send it to the Super Admin entry (its guard routes to login).
    if (pathname === "/") {
      const home = req.nextUrl.clone();
      home.pathname = "/super-admin";
      home.search = "";
      return NextResponse.redirect(home, 302);
    }
    // Module 5.1's (platform) layout needs to know its own request path to avoid a redirect loop
    // on /super-admin/mfa-setup (the MFA-required guard redirect target must not redirect to
    // itself) — Next.js's Server Component headers() has no built-in pathname accessor, so this
    // is threaded through as a plain request header, the same mechanism proxy.ts already uses to
    // pass tenant context (x-tenant-id/x-tenant-subdomain) downstream in step 7 below.
    return NextResponse.next({ request: { headers: sanitizedHeaders(req, pathname) } });
  }

  // Module 15.2: `www` is a reserved subdomain, never a tenant. Send it to the canonical marketing host (path + query kept)
  // instead of the misleading "No such company" page. Always applies when the request reaches this proxy (the wildcard routes www).
  if (host === `www.${ROOT_DOMAIN}`) {
    const url = req.nextUrl.clone();
    url.host = ROOT_DOMAIN;
    return NextResponse.redirect(url, 308);
  }

  // Step 4: extract + resolve subdomain via cache.
  let subdomain = extractSubdomain(host);
  // SD-443: a host outside ROOT_DOMAIN may be a tenant's VERIFIED custom domain (primary resolution target once verified).
  let customHost: string | null = null;
  let customTenant: Awaited<ReturnType<typeof getCachedTenant>> = null;
  if (!subdomain) {
    try {
      customTenant = await getCachedTenantByDomain(host);
    } catch (err) {
      console.error("[proxy] custom-domain resolution failed", err instanceof Error ? err.name : "unknown");
    }
    if (customTenant?.subdomain) {
      subdomain = customTenant.subdomain;
      customHost = host;
    }
  }
  if (!subdomain) {
    // Host doesn't match the root domain or any recognized subdomain shape at all (e.g. a
    // request with a completely unrelated Host header) — treat the same as an unknown tenant.
    const url = req.nextUrl.clone();
    url.pathname = "/tenant-not-found";
    url.search = "?subdomain=" + encodeURIComponent(host);
    const res = NextResponse.rewrite(url, { status: 404, request: { headers: sanitizedHeaders(req, pathname) } });
    res.cookies.delete("agrosphere.tenant-session-token");
    return res;
  }

  // Module 7.1 Pass IV (item 16): tenant resolution itself failing (Postgres unreachable after
  // getCachedTenant's Redis fallback) must not surface as a crash or as "No such company" for a
  // store that exists. Serve the neutral, chrome-free "temporarily unavailable" page (accurate
  // copy for an outage) with a 503 so crawlers/monitors see a transient failure.
  let tenant: Awaited<ReturnType<typeof getCachedTenant>>;
  try {
    tenant = customTenant ?? (await getCachedTenant(subdomain));
  } catch (err) {
    // Module 14.3: name + code only (a raw driver error can echo the connection string / query parameters).
    console.error("[proxy] tenant resolution failed", err instanceof Error ? err.name : "unknown", (err as { code?: unknown } | null)?.code ?? "");
    const url = req.nextUrl.clone();
    url.pathname = "/tenant-suspended";
    url.search = "";
    const res = NextResponse.rewrite(url, { status: 503, request: { headers: sanitizedHeaders(req, pathname) } });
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
    const res = NextResponse.rewrite(url, { status: 404, request: { headers: sanitizedHeaders(req, pathname) } });
    // Actually clear the cookie via an expired Set-Cookie, not just skip setting a new one.
    res.cookies.set("agrosphere.tenant-session-token", "", { expires: new Date(0), path: "/" });
    return res;
  }

  // SD-443 canonical redirect: a tenant with a verified custom domain is served from it; the platform subdomain 308s there for
  // public GET/HEAD pages only (dashboard + API stay on the subdomain so staff sessions/cookies keep working).
  if (!customHost && tenant.customDomain && (req.method === "GET" || req.method === "HEAD") && !pathname.startsWith("/api/") && !pathname.startsWith("/dashboard") && !pathname.startsWith("/_next")) {
    const url = req.nextUrl.clone();
    url.protocol = ROOT_HAS_PORT ? req.nextUrl.protocol : "https:";
    url.host = tenant.customDomain;
    url.port = "";
    return NextResponse.redirect(url, 308);
  }

  // Step 6: suspended tenant, non-exempt path.
  // Soft-deleted tenants are treated like suspended ones (same exempt paths). Impersonation handoff/end are
  // always exempt; a request carrying a tenant session cookie to /dashboard or /api/dashboard passes through so
  // the route/layout guards decide (impersonation sessions bypass, the tenant's own users get tenant_suspended).
  // Billing/orders recovery exemptions exist for SUSPENDED tenants only: a soft-deleted tenant has no recovery path for its own users.
  // A2/SD-114: a pending (not yet approved) or rejected application has no storefront yet: the same 503 + Retry-After block as a deleted store (was 200 with an "unavailable" page, and 200 HTML on /api).
  const notLive = tenant.status === "pending" || tenant.status === "rejected";
  if ((tenant.status === "suspended" || tenant.isDeleted || notLive) && (tenant.isDeleted || notLive || !isSuspendedTenantExemptPath(pathname))) {
    const isImpersonationPath = pathname === "/api/impersonation-handoff" || pathname === "/api/impersonation-end";
    const isGuardedDashboardPath =
      pathname === "/dashboard" || pathname.startsWith("/dashboard/") || pathname.startsWith("/api/dashboard/");
    const hasSessionCookie = req.cookies.has("agrosphere.tenant-session-token");
    if (pathname !== "/tenant-suspended" && !isImpersonationPath && !(isGuardedDashboardPath && hasSessionCookie && !tenant.isDeleted && !notLive)) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: tenant.isDeleted ? "tenant_deleted" : notLive ? "tenant_not_live" : "tenant_suspended", message: "This store is currently unavailable.", retryable: false },
          { status: 503, headers: { "Retry-After": "3600" } }
        );
      }
      const url = req.nextUrl.clone();
      url.pathname = "/tenant-suspended";
      url.search = "";
      const rewriteHeaders = sanitizedHeaders(req, pathname);
      rewriteHeaders.set("x-tenant-id", tenant.tenantId);
      const res = NextResponse.rewrite(url, { status: 503, request: { headers: rewriteHeaders } });
      res.headers.set("Retry-After", "3600");
      return res;
    }
  }

  // Module 14.1: general abuse throttle for a RESOLVED tenant host (key scope = host, so tenants never share a budget).
  const limitedTenant = await edgeThrottle(req, host);
  if (limitedTenant) return limitedTenant;

  // Step 7: known + active (or suspended-but-exempt) subdomain — attach tenantId to request
  // context for the REST OF THIS PIPELINE ONLY, via a request header. Downstream route
  // handlers/server components MUST re-derive tenantId from the verified session independently
  // (SRS 5.1.5's defense-in-depth principle) — this header is never treated as authoritative by
  // anything past this middleware.
  ctx.tenant = tenant; // Module 17: lets proxy() decide editor framing AFTER tenant resolution
  const requestHeaders = sanitizedHeaders(req, pathname);
  requestHeaders.set("x-tenant-id", tenant.tenantId);
  requestHeaders.set("x-tenant-subdomain", subdomain);
  if (customHost) requestHeaders.set("x-tenant-custom-domain", customHost);
  // Same mechanism as the platform-host branch above (Module 5.1) — the (dashboard) layout guard
  // (app/(dashboard)/layout.tsx) reads this to exempt /dashboard/login and /dashboard/403 from the
  // auth guard. Without it, an unauthenticated visit to /dashboard/login on a tenant subdomain
  // read pathname as "", never matched the exemption, hit the guard's own
  // unauthenticated->redirect("/dashboard/login"), and looped against itself (confirmed via a real
  // curl request: HTTP 307 Location: /dashboard/login, repeating). Found while testing Module 6.2.
  requestHeaders.set("x-pathname", pathname);
  requestHeaders.set("x-search", req.nextUrl.search);
  // Module 17 (17.3 steps 1+2): ONE decision for the editor canvas. When allowed, the response may be framed AND the forwarded request carries
  // x-editor-canvas=1 so storefront readers bypass the Data Cache and render drafts. Every other request had the header stripped above.
  if (await isEditorCanvasRequest(req, tenant)) {
    ctx.editorFrame = true;
    requestHeaders.set(EDITOR_CANVAS_HEADER, "1");
  }

  // Module 7.4 — the canonical guest-identity cookie (lib/guest-identity.ts), set on the FIRST
  // Storefront request if absent/invalid. Injected into the forwarded request too, so this very
  // request's server components already see a stable anonymousId (a guest's first render and
  // their first Add to Cart resolve to the same identity). Never on /dashboard or /api.
  // SF3: the tenant About page is the (storefront)/our-story route (the (marketing)/about page owns the literal path /about, and two
  // route groups cannot serve the same path: same hostname-based disambiguation as "/" above). On a tenant host /about is rewritten to
  // /our-story (the URL bar stays /about); a direct /our-story hit is redirected to the canonical /about.
  if (pathname === "/our-story") {
    const back = req.nextUrl.clone();
    back.pathname = "/about";
    return NextResponse.redirect(back, 308);
  }
  const passThrough = () => {
    if (pathname === "/about") {
      const url = req.nextUrl.clone();
      url.pathname = "/our-story";
      return NextResponse.rewrite(url, { request: { headers: requestHeaders } });
    }
    return NextResponse.next({ request: { headers: requestHeaders } });
  };
  if (isAnonymousIdPath(pathname)) {
    const anon = prepareAnonymousIdForProxy(req, requestHeaders);
    const res = passThrough();
    commitAnonymousIdForProxy(res, anon);
    return res;
  }
  return passThrough();
}

// Module 14.4: additive wrapper around the unchanged tenant-resolution pipeline above. A fresh per-request nonce goes
// into the FORWARDED request (x-nonce for our layouts + the CSP request header Next reads to nonce its own scripts),
// overwriting any client-supplied copies; the interface policy is then set on whatever response the pipeline produced
// (pass-through, rewrite, redirect or 429). Module 3.3's route-level session re-derivation is untouched and independent.
export async function proxy(req: NextRequest) {
  // SF1: undecodable percent-encoding (e.g. /products/%E0%A4%A) made Next answer 500; it is a client error.
  if (hasMalformedPercentEncoding(req.nextUrl.pathname)) return new NextResponse("Bad request", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  const nonce = generateNonce();
  const headers = new Headers(req.headers);
  // AWS Amplify hands the server its internal compute URL as Host. APP_PUBLIC_HOST (set only there) restores the site's own
  // host from server config, never from a client header. Unset (Vercel, local) leaves Host untouched.
  if (process.env.APP_PUBLIC_HOST) headers.set("host", process.env.APP_PUBLIC_HOST);
  const host = normalizeHost(headers.get("host"));
  const iface = detectInterface(host, req.nextUrl.pathname, ROOT_DOMAIN, PLATFORM_HOST);
  const frameSrcSelf = iface === "dashboard" && isEditorShellPath(req.nextUrl.pathname);
  const csp = buildCspHeader(nonce, iface, { frameSrcSelf });
  headers.set("x-nonce", nonce);
  headers.set(cspHeaderName(), csp);
  // A client-sent x-editor-canvas on a MUTATING request can only RESTRICT (the canvas bridge adds it to its fetches, because browsers send
  // Sec-Fetch-Dest: empty for fetch() inside an iframe). It is carried on a separate internal header and never grants edit mode.
  const clientCanvasMutation = headers.get(EDITOR_CANVAS_HEADER) === "1" && !["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase());
  headers.delete(EDITOR_CANVAS_HEADER); // never trust a client-sent copy; resolveRequest re-adds it only when framing is allowed
  headers.delete("x-editor-mutation-block");
  if (clientCanvasMutation) headers.set("x-editor-mutation-block", "1");
  const ctx: { tenant?: { tenantId: string; liveEditorDisabled?: boolean }; editorFrame?: boolean } = {};
  const res = await resolveRequest(new NextRequest(req, { headers }), ctx);
  // Module 17 (17.3 step 1): the only framing exception. next.config.ts keeps X-Frame-Options: DENY for everything; a header set here wins
  // (verified by tests/module17-editor/fr-m17-editor-framing.test.mts: exactly one X-Frame-Options value on an editor response).
  let finalCsp = csp;
  if (ctx.editorFrame) {
    finalCsp = buildCspHeader(nonce, iface, { frameAncestorsSelf: true });
    res.headers.set("X-Frame-Options", "SAMEORIGIN");
    res.headers.set("Cache-Control", "private, no-store");
    res.headers.append("Vary", "Cookie"); // best effort: Next may replace Vary at render; Cache-Control: no-store is the real guarantee
  }
  res.headers.set(cspHeaderName(), finalCsp);
  return res;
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
    "/((?!_next/static|_next/image|favicon.ico|api/webhooks|api/auth/(?:session|csrf|providers|callback|signin|signout|error|verify-request)|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)$).*)",
  ],
};

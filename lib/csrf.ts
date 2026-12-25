// CSRF policy per SRS 5.1.10: "All custom state-changing route handlers... independently verify
// the request's Origin/Referer header against the resolved tenant's subdomain before processing,
// in addition to relying on SameSite=Lax cookies as a baseline defense."
//
// FIXED COMPOSITION ORDER — a standing convention every later module must follow identically,
// not a per-route choice: withCsrfCheck ALWAYS wraps OUTSIDE any Module 3.3 guard composition.
//
//   CORRECT:   withCsrfCheck(async (req) => { await guardDashboardRoute(...); ...handler... })
//   WRONG:     guardDashboardRoute wrapping withCsrfCheck internally
//
// An Origin/Referer mismatch must be rejected BEFORE any session/role/tenant-match/MFA/plan-tier
// guard work runs: (a) defense-in-depth — a forged cross-origin request is rejected at the
// cheapest possible check, before touching the database at all; (b) consistency — if different
// routes composed these two wrappers in opposite orders, the resulting behavior (and cost
// profile under a forged-request flood) would differ route-to-route with no one noticing, since
// both orders "work" functionally for a legitimate request. Modules 4.5/4.6 already follow this
// convention — any later module using withCsrfCheck must match this exact order.
//
// Stripe-redirect note (addresses SRS 5.1.4's already-flagged concern): a Stripe Checkout
// redirect back to a tenant's /checkout/success page is a legitimate cross-origin NAVIGATION
// (a top-level GET, not a state-changing POST/PUT/DELETE originating from a form/fetch on
// another origin), so it is never wrapped in withCsrfCheck at all — this wrapper is only ever
// applied to the state-changing MUTATION routes themselves (e.g. the route that creates the
// Checkout Session), never to the redirect-target page Stripe sends the browser back to. Module
// 8 does not need to special-case this; it simply never wraps the success-page route.

import { NextRequest, NextResponse } from "next/server";
import { assertNotEditorMutation } from "@/lib/cms/editor-guard";

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";
const PLATFORM_HOST = process.env.PLATFORM_HOST ?? `admin.${ROOT_DOMAIN}`;

// CRITICAL, found during Module 3's post-hoc audit: this function previously decided whether to
// bypass the CSRF check based ONLY on whether the REQUEST'S OWN Origin header claimed to be
// localhost/127.0.0.1 — i.e. attacker-controlled input decided whether the security check
// applied at all. Confirmed exploitable directly: a real request to the real running server with
// `Origin: http://localhost:9999` (a port that isn't even this app) was accepted. In production,
// any external attacker could forge `Origin: http://localhost` and bypass CSRF entirely. Fixed to
// gate the bypass on `process.env.NODE_ENV !== "production"` (a server-side, non-client-
// controlled signal) IN ADDITION TO the origin shape — never on request content alone.
function isLocalDevOrigin(origin: string): boolean {
  if (process.env.NODE_ENV === "production") return false;
  try {
    const url = new URL(origin);
    // `*.localhost` (e.g. `test-tenant.localhost:3000`) is this project's OWN documented local
    // tenant-subdomain dev convention (see proxy.ts's extractSubdomain/ROOT_DOMAIN handling,
    // which resolves exactly these hosts) — a bare `=== "localhost"` check rejected every
    // tenant-scoped dashboard route's CSRF check in local dev, since a real tenant_owner session
    // always has Origin: http://<subdomain>.localhost:3000. Confirmed directly while testing
    // Module 6.2: the real "Skip setup guide" action 403'd end-to-end for this exact reason.
    return (
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname.endsWith(".localhost")
    );
  } catch {
    return false;
  }
}

// SA-A-04: platform (Super Admin) mutations accept ONLY the platform host as Origin. The marketing root is same-site as admin.<root>, so a
// request forged from script on the root-domain site would carry the (SameSite=Lax) platform cookie and previously passed the null allowlist.
// "_" cannot occur in a DNS label, so this sentinel can never collide with a real tenant subdomain.
export const PLATFORM_ONLY = "__platform_host_only__";

// D-003: plain-http origins are accepted only when the app itself is served over http (a localhost ROOT_DOMAIN: local prod-build rehearsal);
// a real deployment is https-only (HSTS), so an `http://` Origin there can only come from a downgrade/MITM and must not pass (ASVS 4.2.2 / 12.1).
const HTTP_ORIGINS_ALLOWED = /^localhost(:\d+)?$/i.test(ROOT_DOMAIN);
const httpToo = (hosts: string[]): string[] => hosts.flatMap((h) => (HTTP_ORIGINS_ALLOWED ? [`https://${h}`, `http://${h}`] : [`https://${h}`]));

function expectedOrigins(resolvedSubdomain: string | null): string[] {
  if (resolvedSubdomain === PLATFORM_ONLY) return httpToo([PLATFORM_HOST]);
  if (resolvedSubdomain === null) {
    // Marketing Site (root domain) or Super Admin (platform host) — their own state-changing
    // routes expect the root domain or the platform host as Origin, never a tenant subdomain.
    return httpToo([ROOT_DOMAIN, PLATFORM_HOST]);
  }
  return httpToo([`${resolvedSubdomain}.${ROOT_DOMAIN}`]);
}

// resolvedSubdomain: the tenant subdomain resolved for this request (Module 3.2), or null for
// Marketing Site/Super Admin routes with no tenant context.
export function verifyOriginMatchesTenant(request: Request, resolvedSubdomain: string | null): boolean {
  const origin = request.headers.get("origin") ?? request.headers.get("referer");
  if (!origin) return false;

  if (isLocalDevOrigin(origin)) return true;

  const expected = expectedOrigins(resolvedSubdomain);
  // SD-443: proxy.ts sets x-tenant-custom-domain (stripped from client input) only when the host resolved via a verified custom domain.
  const custom = resolvedSubdomain && resolvedSubdomain !== PLATFORM_ONLY ? request.headers.get("x-tenant-custom-domain") : null;
  if (custom && /^[a-z0-9.-]+$/i.test(custom)) expected.push(...httpToo([custom.toLowerCase()]));
  return expected.some((e) => origin === e || origin.startsWith(`${e}/`));
}

// Marketing Site CSRF variant — Module 4.5 (signup/get-started wizard) is the FIRST Module 4
// sub-module to need this; Module 4.6 (Contact/Sales) reuses this exact helper rather than
// building its own, per 4.5's Master Prompt. Functionally this is identical to calling
// verifyOriginMatchesTenant(request, null) directly — expectedOrigins(null) already checks
// against ROOT_DOMAIN/PLATFORM_HOST, the correct target for a request with no tenant subdomain —
// but this named wrapper exists so call sites in Module 4's marketing routes read as an explicit
// "this is a marketing-root route, not a tenant-scoped one" intent signal, rather than every
// marketing route having to pass a bare `null` with no comment explaining why.
export function verifyOriginMatchesMarketingRoot(request: Request): boolean {
  return verifyOriginMatchesTenant(request, null);
}

// Resolver for TENANT-scoped (/api/dashboard/*) mutation routes: the tenant subdomain proxy.ts
// attaches as x-tenant-subdomain (proxy.ts always overwrites it on tenant hosts and strips it on
// the root/platform hosts, so a client can't inject it). Passing `null` instead — as Module 6.1's
// staff/account/MFA routes originally did — makes the check expect the MARKETING ROOT/platform
// origin, which rejects every legitimate tenant-subdomain request with 403 invalid_origin the
// moment NODE_ENV=production disables the local-dev bypass (Module 6.5 identified the same issue
// for its own routes: lib/orders/route-guard.ts's identical helper).
export function tenantSubdomainFromRequest(req: NextRequest): string | null {
  return req.headers.get("x-tenant-subdomain");
}

export type CsrfHandler =(req: NextRequest, ...args: unknown[]) => Promise<NextResponse> | NextResponse;

// resolvedSubdomain: either a static value (null for Marketing Site/Super Admin routes, which
// have no per-request tenant context) or a function reading it off the current request (e.g.
// the `x-tenant-subdomain` header proxy.ts attaches — read here only as an untrusted HINT for
// the CSRF Origin check itself, never as an authoritative tenant identity; the actual guard
// pipeline, Module 3.3, independently re-derives tenant identity from the session). This wrapper
// has no session/tenant-resolution context of its own at this point in the request lifecycle —
// it runs BEFORE any guard, per the fixed composition order documented above.
export function withCsrfCheck(
  resolvedSubdomain: string | null | ((req: NextRequest) => string | null),
  handler: CsrfHandler
): CsrfHandler {
  return async (req, ...args) => {
    // Module 17 / 17.10 step 10.5: the ONE shared edit-mode safety check. A mutation made from inside the editor canvas (Sec-Fetch-Dest: iframe or
    // X-Editor-Canvas: 1) is refused with 403 BEFORE any origin/guard/handler work, so it can create no Order, Stripe session, account or email.
    // Stripe webhooks never use this wrapper (server-to-server, outside the proxy matcher).
    const editorBlocked = assertNotEditorMutation(req);
    if (editorBlocked) return editorBlocked;
    const subdomain = typeof resolvedSubdomain === "function" ? resolvedSubdomain(req) : resolvedSubdomain;
    // subdomain === null routes through verifyOriginMatchesMarketingRoot rather than calling
    // verifyOriginMatchesTenant(req, null) directly — this is the actual, enforced equivalence
    // the two functions' doc comments assert, not just a claim; every Marketing Site route
    // passing `null` here (Module 4.5, 4.6) genuinely exercises the named marketing-root helper.
    const originOk =
      subdomain === null ? verifyOriginMatchesMarketingRoot(req) : verifyOriginMatchesTenant(req, subdomain);
    if (!originOk) {
      // Standard {error, message, retryable} ApiError shape (lib/api-error.ts) — every route
      // wrapped by withCsrfCheck must emit this shape per SRS 5.22a; a bare {error} (this
      // function's shape prior to Module 4.5's audit) failed that contract for every route using
      // this wrapper project-wide, not just Module 4's routes.
      return NextResponse.json(
        { error: "invalid_origin", message: "Invalid request origin.", retryable: false },
        { status: 403 }
      );
    }
    return handler(req, ...args);
  };
}

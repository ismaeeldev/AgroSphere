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
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function expectedOrigins(resolvedSubdomain: string | null): string[] {
  if (resolvedSubdomain === null) {
    // Marketing Site (root domain) or Super Admin (platform host) — their own state-changing
    // routes expect the root domain or the platform host as Origin, never a tenant subdomain.
    return [`https://${ROOT_DOMAIN}`, `https://${PLATFORM_HOST}`, `http://${ROOT_DOMAIN}`, `http://${PLATFORM_HOST}`];
  }
  return [`https://${resolvedSubdomain}.${ROOT_DOMAIN}`, `http://${resolvedSubdomain}.${ROOT_DOMAIN}`];
}

// resolvedSubdomain: the tenant subdomain resolved for this request (Module 3.2), or null for
// Marketing Site/Super Admin routes with no tenant context.
export function verifyOriginMatchesTenant(request: Request, resolvedSubdomain: string | null): boolean {
  const origin = request.headers.get("origin") ?? request.headers.get("referer");
  if (!origin) return false;

  if (isLocalDevOrigin(origin)) return true;

  const expected = expectedOrigins(resolvedSubdomain);
  return expected.some((e) => origin === e || origin.startsWith(`${e}/`));
}

export type CsrfHandler = (req: NextRequest, ...args: unknown[]) => Promise<NextResponse> | NextResponse;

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
    const subdomain = typeof resolvedSubdomain === "function" ? resolvedSubdomain(req) : resolvedSubdomain;
    if (!verifyOriginMatchesTenant(req, subdomain)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
    return handler(req, ...args);
  };
}

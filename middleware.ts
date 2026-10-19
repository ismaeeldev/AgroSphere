import { NextRequest, NextResponse } from "next/server";
import { getCachedTenant } from "@/lib/tenant-cache";
import { isSuspendedTenantExemptPath } from "@/lib/suspended-tenant-exemptions";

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

export async function middleware(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").toLowerCase().replace(/\.$/, "");
  const { pathname, search } = req.nextUrl;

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
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }

  // Step 3: platform host — route into Super Admin exclusively, no tenant context.
  if (host === PLATFORM_HOST) {
    return NextResponse.next();
  }

  // Step 4: extract + resolve subdomain via cache.
  const subdomain = extractSubdomain(host);
  if (!subdomain) {
    // Host doesn't match the root domain or any recognized subdomain shape at all (e.g. a
    // request with a completely unrelated Host header) — treat the same as an unknown tenant.
    const url = req.nextUrl.clone();
    url.pathname = "/tenant-not-found";
    url.search = "?subdomain=" + encodeURIComponent(host);
    const res = NextResponse.rewrite(url);
    res.cookies.delete("agrosphere.tenant-session-token");
    return res;
  }

  const tenant = await getCachedTenant(subdomain);

  // Step 5: unknown subdomain.
  if (!tenant) {
    const url = req.nextUrl.clone();
    url.pathname = "/tenant-not-found";
    url.search = "?subdomain=" + encodeURIComponent(subdomain);
    const res = NextResponse.rewrite(url);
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
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-tenant-id", tenant.tenantId);
  requestHeaders.set("x-tenant-subdomain", subdomain);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: [
    // Per SRS 5.1.7: exclude static assets, /api/webhooks/* (Stripe signature-verified, must
    // never be redirected/maintenance-paged — no real route exists yet, Module 8 builds it, but
    // the exclusion is correctly present now as a forward-looking measure), and BOTH NextAuth
    // route trees (Module 3.1's two separate configs) — neither must ever be intercepted by
    // tenant-resolution logic.
    "/((?!_next/static|_next/image|favicon.ico|api/webhooks|api/auth|api/platform-auth|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)$).*)",
  ],
};

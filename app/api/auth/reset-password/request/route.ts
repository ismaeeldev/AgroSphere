import { clientIp } from "@/lib/rate-limit/ip";
import { NextRequest, NextResponse, after } from "next/server";
import { normalizeEmail } from "@/lib/storefront/customer-api";
import { processTenantResetRequest } from "@/lib/password-reset-service";
import { checkResetRateLimit, checkResetTenantLimit, RESET_RATE_WINDOW_SECONDS } from "@/lib/reset-rate-limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withCsrfCheck } from "@/lib/csrf";
import { getCachedTenant } from "@/lib/tenant-cache";
import { withErrorHandling } from "@/lib/with-error-handling";

// Tenant-scoped (storefront + dashboard staff) password-reset request, SRS 5.1.9 point 1. Scoped to (email, tenant resolved from
// the current subdomain): a request on bayer.agrosphere.com can only ever target a Bayer account with that email.
//
// The response is generic AND produced before any account lookup: the lookup, token insert, audit row and email all run in after(),
// so neither the body, the status, the headers nor the latency can tell an existing account from an unknown one.
//
// withCsrfCheck wraps OUTSIDE this handler (lib/csrf.ts's fixed composition order): a forged cross-origin request is rejected first.
async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  // Emails are stored trimmed + lower-cased + NFKC (signup/login normalise): match and rate-limit on the same form.
  const email = normalizeEmail(body?.email) ?? undefined;
  const subdomain = req.headers.get("x-tenant-subdomain"); // set by proxy.ts, NOT trusted as authoritative: re-resolved below

  if (!email || !subdomain) {
    return NextResponse.json({ error: "Invalid request", message: "Invalid request", retryable: false }, { status: 400 });
  }

  // Re-resolve the tenant independently (SRS 5.1.5 defence in depth).
  const tenant = await getCachedTenant(subdomain);
  if (!tenant) {
    return NextResponse.json({ error: "Invalid request", message: "Invalid request", retryable: false }, { status: 400 });
  }

  const withinLimit = (await checkResetRateLimit(clientIp(req.headers), email)) && (await checkResetTenantLimit(tenant.tenantId));
  if (!withinLimit) {
    return rateLimitedResponse(RESET_RATE_WINDOW_SECONDS, "Too many requests. Please try again later.") as NextResponse;
  }

  after(async () => {
    try {
      await processTenantResetRequest(email, { tenantId: tenant.tenantId, subdomain, status: tenant.status, isDeleted: tenant.isDeleted });
    } catch (err) {
      console.error("[reset-password/request] failed", err instanceof Error ? err.name : "unknown");
    }
  });

  return NextResponse.json({ message: "If an account exists, a reset link has been sent." });
}

export const POST = withErrorHandling(withCsrfCheck((req) => req.headers.get("x-tenant-subdomain"), handler));

import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { resolveNearbyHelpGate } from "@/lib/nearby-help/gate";
import { checkNearbyRateLimit, nearbyClientIp, RATE_LIMIT_MESSAGES } from "@/lib/nearby-help/rate-limit";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getOrCreateAnonymousIdForAction } from "@/lib/guest-identity";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/field-officers/[listingId]/reveal-contact - Module 10.3. The ONLY place a real
// phone/whatsapp value leaves the server. Rate limit bucket is independent from the map endpoint's, keyed
// by customerId (logged in) or anonymousId (guest, Module 7.4). The limit is consumed BEFORE the lookup so
// listing-id enumeration is throttled too.
const NO_STORE = { "Cache-Control": "private, no-store" };
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function err(status: number, error: string, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, message, retryable: status === 429, ...extra }, { status, headers: { ...NO_STORE, ...headers } });
}

async function handler(req: NextRequest, ...args: unknown[]): Promise<NextResponse> {
  const ctx = args[0] as { params: Promise<{ listingId: string }> };
  const gate = await resolveNearbyHelpGate();
  if (gate.state === "no_tenant" || gate.state === "hidden") return err(404, "not_found", "Not found.");
  if (gate.state === "locked") return err(403, "feature_unavailable", "This feature isn't available on this store.");

  const customer = await getStorefrontCustomer(gate.tenantId);
  const identity = customer ? `c:${customer.id}` : `anon:${await getOrCreateAnonymousIdForAction()}`;
  const rl = await checkNearbyRateLimit("reveal", gate.tenantId, identity);
  if (!rl.allowed) {
    return err(429, "rate_limited", RATE_LIMIT_MESSAGES.reveal, { scope: "reveal", retryAfterSeconds: rl.retryAfterSeconds, retryAfter: rl.retryAfterSeconds }, { "Retry-After": String(rl.retryAfterSeconds) });
  }

  // Backstop keyed by IP: the per-identity bucket above can be reset by a guest clearing cookies (fresh anonymousId).
  const ipRl = await checkNearbyRateLimit("revealip", gate.tenantId, nearbyClientIp(req.headers));
  if (!ipRl.allowed) {
    return err(429, "rate_limited", RATE_LIMIT_MESSAGES.revealip, { scope: "reveal", retryAfterSeconds: ipRl.retryAfterSeconds, retryAfter: ipRl.retryAfterSeconds }, { "Retry-After": String(ipRl.retryAfterSeconds) });
  }

  const { listingId } = await ctx.params;
  if (!ID_PATTERN.test(listingId)) return err(404, "not_found", "Officer not found.");
  const listing = await withTenantContext(gate.tenantId, (tx) =>
    tx.officerTenantListing.findFirst({
      where: { id: listingId, tenantId: gate.tenantId, isActive: true },
      select: { officer: { select: { phone: true, whatsapp: true } } },
    })
  );
  if (!listing) return err(404, "not_found", "Officer not found.");
  return NextResponse.json({ phone: listing.officer.phone || null, whatsapp: listing.officer.whatsapp || null }, { headers: NO_STORE });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

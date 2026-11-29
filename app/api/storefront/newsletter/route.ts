import { NextRequest, NextResponse, after } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { apiError, clientIp, normalizeEmail, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { GENERIC_SUBSCRIBE_MESSAGE, subscribeSchema } from "@/lib/newsletter/shared";
import { prepareSubscription } from "@/lib/newsletter/service";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/newsletter - public sign-up (double opt-in). Tenant comes ONLY from the subdomain.
// Order: tenant -> body size/shape (zod, consent must be true) -> honeypot (silent generic success) -> per-IP limit ->
// per-email limit (both fail CLOSED: the thing limited is outbound email to an address the requester may not own) -> subscribe.
// The response is identical whether the address is new, pending, confirmed or unsubscribed (no enumeration).
async function handler(req: NextRequest) {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return apiError(400, "store_unavailable", "This store is unavailable right now.");

  const parsed = subscribeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, "validation_error", "Enter a valid email address and tick the consent box.");
  const email = normalizeEmail(parsed.data.email);
  if (!email) return apiError(400, "validation_error", "Enter a valid email address and tick the consent box.");
  if (parsed.data.website) return NextResponse.json({ ok: true, message: GENERIC_SUBSCRIBE_MESSAGE }, { status: 202, headers: { "Cache-Control": "no-store" } });

  const ip = clientIp(req);
  const ipRl = await limit({ prefix: "ratelimit:newsletter:ip", key: `${tenant.tenantId}:${ip}`, limit: 5, windowSec: 15 * 60, onError: "closed", logTag: "newsletter-ip" });
  if (!ipRl.success) return rateLimitedResponse(ipRl.retryAfterSeconds, "Too many sign-up attempts. Please try again later.") as NextResponse;
  const mailRl = await limit({ prefix: "ratelimit:newsletter:email", key: `${tenant.tenantId}:${email}`, limit: 3, windowSec: 60 * 60, onError: "closed", logTag: "newsletter-email" });
  // Over the per-email limit: answer exactly like a success (nothing is sent), so the limiter cannot be used to probe an address.
  if (!mailRl.success) return NextResponse.json({ ok: true, message: GENERIC_SUBSCRIBE_MESSAGE }, { status: 202, headers: { "Cache-Control": "no-store" } });

  const chrome = await getStorefrontChromeData(tenant.tenantId);
  const { send } = await prepareSubscription({ tenantId: tenant.tenantId, subdomain: tenant.subdomain, storeName: chrome.tenantName || "this store", email, ip });
  if (send) {
    // The mail goes out after the response (fast form); outside a Next request scope (handler tests) it is simply awaited.
    try {
      after(send);
    } catch {
      await send();
    }
  }
  return NextResponse.json({ ok: true, message: GENERIC_SUBSCRIBE_MESSAGE }, { status: 202, headers: { "Cache-Control": "no-store" } });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

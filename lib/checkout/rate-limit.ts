import { limit } from "@/lib/rate-limit/limit";
import type { CounterStore } from "@/lib/rate-limit/store";

// Module 14.1 (SRS 5.6 row 10) - /api/checkout's OWN rate limit (card-testing / spam), distinct from and run
// alongside Module 7.6's idempotency cache. Two buckets, both must pass:
//   per authenticated customer ("session"): ratelimit:checkout:customer:{tenantId}:{customerId}  10 / 10 min
//   per IP                               : ratelimit:checkout:ip:{tenantId}:{ip}                  300 / 10 min (F-1083)
// Checkout requires auth (7.6), so the guest anonymousId branch does not apply. Store outage -> per-process counter.
// F-1083: the IP bucket is generous (a cooperative office or internet cafe shares one address); the per-customer bucket and the failed-payment guard do the real throttling.
export const CHECKOUT_LIMITS = { customer: { limit: 10, windowSec: 600 }, ip: { limit: 300, windowSec: 600 } } as const;

export async function checkCheckoutRateLimit(
  tenantId: string,
  customerId: string,
  ip: string,
  store?: CounterStore,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const [c, i] = await Promise.all([
    limit({ prefix: "ratelimit:checkout:customer", key: `${tenantId}:${customerId}`, ...CHECKOUT_LIMITS.customer, onError: "memory", store, logTag: "checkout" }),
    limit({ prefix: "ratelimit:checkout:ip", key: `${tenantId}:${ip}`, ...CHECKOUT_LIMITS.ip, onError: "memory", store, logTag: "checkout" }),
  ]);
  return { allowed: c.success && i.success, retryAfterSeconds: Math.max(c.retryAfterSeconds, i.retryAfterSeconds) };
}

// Module 7.6 audit (qa7b) - discount-code brute force: POST /api/storefront/checkout/validate-discount reveals the exact
// reason a code is invalid, so it is an oracle for guessing live codes. Per customer, per tenant: 20 / 10 min.
export const DISCOUNT_VALIDATE_LIMIT = { limit: 20, windowSec: 600 } as const;

export async function checkDiscountValidateRateLimit(
  tenantId: string,
  customerId: string,
  store?: CounterStore,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const r = await limit({ prefix: "ratelimit:discount-validate", key: `${tenantId}:${customerId}`, ...DISCOUNT_VALIDATE_LIMIT, onError: "memory", store, logTag: "discount-validate" });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
}

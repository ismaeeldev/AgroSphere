import { Redis } from "@upstash/redis";
import type { CheckoutSessionSuccess } from "./shared";

// ============================================================================================
// Module 7.6 (SRS 4.3.4) — the create-session route's short-lived Idempotency-Key dedup layer, on
// the existing Upstash instance.
//
// !!! SUCCESS-ONLY CACHING — THE ONE RULE MOST LIKELY TO BE IMPLEMENTED WRONG. READ BEFORE EDITING.
//
//   * ONLY a SUCCESSFUL create-session result ({ checkoutUrl, orderId }) is ever written to the
//     result key (cacheCheckoutSuccess). A repeat of the SAME key inside the TTL replays that
//     success verbatim instead of creating a second Order / second Stripe Checkout Session —
//     exactly the double-click / retry-after-dropped-response case SRS 4.3.4 exists for.
//   * A FAILURE (insufficient_stock, applicator_credential_required, discount_invalid,
//     validation_error, cart_empty, a crash ...) is NEVER cached and NEVER replayed. The retry
//     re-runs every real check fresh. Caching failures would create a PERMANENT-FAILURE TRAP: a
//     farmer who fixes the problem (lowers a quantity, types the license number) and retries
//     would keep receiving the stale cached failure for the rest of the TTL, with no way out.
//     There is deliberately NO function in this file that can store a failure.
//   * The in-flight LOCK below is not a cached result: it only exists WHILE a request with this key
//     is being processed (so a double-click's second request cannot run the checks concurrently and
//     create a second order), and it is always released when that request finishes — success OR
//     failure. The second request gets a retryable `checkout_in_progress`, never a replayed failure.
//
// SCOPING: every key is namespaced by tenantId AND customerId in addition to the client UUID, so
// the same UUID sent by a DIFFERENT customer (or on a different tenant) can never be treated as a
// duplicate of someone else's attempt — UUID global-uniqueness is not the only collision guard.
//
// REDIS OUTAGE: fails OPEN (logged) — checkout must not die with the cache. The database is the
// backstop: Order has a UNIQUE (tenantId, customerId, checkoutIdempotencyKey) index, so even with
// Redis down a duplicate insert for the same key is rejected and the route replays the first order.
// ============================================================================================

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

/** How long a successful result is replayable for the same key ("a few minutes"). */
export const CHECKOUT_RESULT_TTL_SECONDS = 10 * 60;
/** Upper bound on one in-flight attempt (route maxDuration is 10s per SRS 5.9; generous margin). */
const CHECKOUT_LOCK_TTL_SECONDS = 30;

function resultKey(tenantId: string, customerId: string, idempotencyKey: string): string {
  return `checkout:idem:result:${tenantId}:${customerId}:${idempotencyKey}`;
}
function lockKey(tenantId: string, customerId: string, idempotencyKey: string): string {
  return `checkout:idem:lock:${tenantId}:${customerId}:${idempotencyKey}`;
}

function isSuccessShape(v: unknown): v is CheckoutSessionSuccess {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as CheckoutSessionSuccess).checkoutUrl === "string" &&
    typeof (v as CheckoutSessionSuccess).orderId === "string"
  );
}

/** A previously cached SUCCESS for this (tenant, customer, key), or null. */
export async function getCachedCheckoutSuccess(
  tenantId: string,
  customerId: string,
  idempotencyKey: string,
  bodyHash?: string
): Promise<CheckoutSessionSuccess | null> {
  try {
    const cached = await redis.get<unknown>(resultKey(tenantId, customerId, idempotencyKey));
    if (!isSuccessShape(cached)) return null;
    // Replay only for the SAME request body (address/code/license): the client attempt key does not
    // cover the address, so a changed address must reach the server-side fingerprint check instead.
    if (bodyHash !== undefined && (cached as { h?: unknown }).h !== bodyHash) return null;
    return { checkoutUrl: cached.checkoutUrl, orderId: cached.orderId };
  } catch (err) {
    console.error("[checkout] idempotency cache read failed; continuing (DB unique index is the backstop)", err);
    return null;
  }
}

/** Stores a SUCCESS result. The only writer of the result key — there is no failure counterpart. */
export async function cacheCheckoutSuccess(
  tenantId: string,
  customerId: string,
  idempotencyKey: string,
  result: CheckoutSessionSuccess,
  bodyHash?: string
): Promise<void> {
  try {
    await redis.set(
      resultKey(tenantId, customerId, idempotencyKey),
      { checkoutUrl: result.checkoutUrl, orderId: result.orderId, ...(bodyHash !== undefined ? { h: bodyHash } : {}) },
      { ex: CHECKOUT_RESULT_TTL_SECONDS }
    );
  } catch (err) {
    console.error("[checkout] idempotency cache write failed; continuing (DB unique index is the backstop)", err);
  }
}

/**
 * "acquired": this request owns the attempt. "held": another request with the SAME key is being
 * processed right now. "unavailable": Redis is down — proceed (fail open; DB index backstop).
 */
export async function acquireCheckoutLock(
  tenantId: string,
  customerId: string,
  idempotencyKey: string
): Promise<"acquired" | "held" | "unavailable"> {
  try {
    const ok = await redis.set(lockKey(tenantId, customerId, idempotencyKey), "1", {
      nx: true,
      ex: CHECKOUT_LOCK_TTL_SECONDS,
    });
    return ok === "OK" ? "acquired" : "held";
  } catch (err) {
    console.error("[checkout] idempotency lock failed; continuing (DB unique index is the backstop)", err);
    return "unavailable";
  }
}

export async function releaseCheckoutLock(tenantId: string, customerId: string, idempotencyKey: string): Promise<void> {
  try {
    await redis.del(lockKey(tenantId, customerId, idempotencyKey));
  } catch (err) {
    // The lock's own TTL frees it shortly anyway.
    console.error("[checkout] idempotency lock release failed (expires on its own)", err);
  }
}

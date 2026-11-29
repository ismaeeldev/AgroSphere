import Stripe from "stripe";

// Module 8.1 — the single place the platform's Stripe SDK client is constructed. TEST-MODE ONLY
// until Module 15.3: refuses to build a client from a live-mode secret key unless STRIPE_ALLOW_LIVE=true AND
// NODE_ENV=production, so a carried-over live key can never be used by accident (dev, preview, staging).
export class StripeNotConfiguredError extends Error {
  constructor(message = "STRIPE_SECRET_KEY is not set.") {
    super(message);
    this.name = "StripeNotConfiguredError";
  }
}

/** The pinned Stripe API version (webhook endpoints must use the same one). Cast at the call site so a newer SDK minor, which types only its own latest version, can never fail the type check: changing the API version is a deliberate edit here, not a side effect of a dependency bump. */
export const STRIPE_API_VERSION = "2026-09-30.endive" as const;

/** Secret (sk_live_) and restricted (rk_live_) live-mode keys. */
export const LIVE_KEY_RE = /^(sk|rk)_live_/;


let cached: Stripe | null = null;

/**
 * A live key is accepted only with an explicit opt-in AND production. NODE_ENV alone is not enough:
 * `next start`, local production builds and Vercel preview/staging deployments all run with
 * NODE_ENV=production, so a carried-over live key would otherwise be accepted there.
 */
export function liveKeyAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "production" && env.STRIPE_ALLOW_LIVE === "true";
}

export function getStripe(): Stripe {
  if (cached) return cached;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new StripeNotConfiguredError();
  if (LIVE_KEY_RE.test(key) && !liveKeyAllowed()) {
    throw new StripeNotConfiguredError(
      "Refusing to use a live-mode Stripe key: it needs NODE_ENV=production AND STRIPE_ALLOW_LIVE=true."
    );
  }
  // SF-B audit: measured Stripe time per call is 0.4 to 0.8 s; the 12 to 16 s seen on the checkout error path is database round trips on the
  // remote dev DB, not Stripe retries. A hung Stripe call must still never run past the 10 s checkout ceiling (default timeout is 80 s), so
  // bound each request to 6 s with one network retry: the customer then gets the friendly "nothing was charged, try again" error quickly.
  cached = new Stripe(key, { maxNetworkRetries: 1, timeout: 6000, apiVersion: STRIPE_API_VERSION as Stripe.StripeConfig["apiVersion"] });
  return cached;
}

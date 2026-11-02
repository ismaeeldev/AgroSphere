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
  if (key.startsWith("sk_live_") && !liveKeyAllowed()) {
    throw new StripeNotConfiguredError(
      "Refusing to use a live-mode Stripe key: it needs NODE_ENV=production AND STRIPE_ALLOW_LIVE=true."
    );
  }
  cached = new Stripe(key, { maxNetworkRetries: 2 });
  return cached;
}

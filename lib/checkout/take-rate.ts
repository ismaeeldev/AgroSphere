// Module 8.2 (SRS 5.2.5 / 5.2.6) — PURE helpers for the Stripe Checkout Session: minor-unit math,
// the 0.5% take rate, the pre-Stripe gate (onboarding + demo live-mode lock) and the Session-params
// builder. No I/O, so every rule here is unit-testable without a Stripe key or a database.
import type Stripe from "stripe";

/** SRS 5.2.6 — the platform's take rate. */
export const TAKE_RATE = 0.005;

// Stripe zero-decimal currencies (amounts are whole units, NOT cents). MVP is USD (Order.currency
// defaults to "USD"; the rest of the app formats money with 2 decimals), so this is defensive: a
// naive `* 100` would charge 100x too much in JPY. Three-decimal currencies are deliberately not
// supported (toMinorUnits throws) rather than silently mis-scaled.
const ZERO_DECIMAL = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
]);
const THREE_DECIMAL = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);

export function currencyExponent(currency: string): 0 | 2 {
  const c = currency.toUpperCase();
  if (THREE_DECIMAL.has(c)) throw new Error(`Unsupported three-decimal currency ${c}`);
  return ZERO_DECIMAL.has(c) ? 0 : 2;
}

/** Major units (e.g. 12.34 USD) -> Stripe's integer minor units (1234). */
export function toMinorUnits(amount: number, currency: string): number {
  return Math.round(amount * 10 ** currencyExponent(currency));
}

export function fromMinorUnits(minor: number, currency: string): number {
  return minor / 10 ** currencyExponent(currency);
}

/**
 * The take rate, computed ONCE against the summed net amount in minor units (never per line, so
 * there is no cumulative rounding drift). Half rounds up. `netMinor` is the pre-tax amount the
 * farmer actually pays for the goods (list subtotal minus any coupon) — Stripe Tax is added on top
 * by Stripe and is the tenant's liability, so it is not part of the base.
 */
export function computeApplicationFeeMinor(netMinor: number): number {
  return Math.round((netMinor * 5) / 1000);
}

export type CheckoutGateReason = "stripe_not_ready" | "demo_live_mode_blocked";

export type CheckoutGateResult = { ok: true } | { ok: false; reason: CheckoutGateReason; message: string };

/**
 * Runs BEFORE any Stripe call or Order write. (1) The tenant must be able to receive funds
 * (SRS 5.2.3 / Module 8.1's stripeOnboardingComplete). (2) PROJECT-STATE / Module 15.4: the demo
 * tenant may only ever touch TEST-mode Stripe — refuse if the configured key is a live key.
 */
export function assessCheckoutGate(input: {
  stripeConnectAccountId: string | null;
  stripeOnboardingComplete: boolean;
  isDemo: boolean;
  stripeSecretKey: string | undefined;
}): CheckoutGateResult {
  if (input.isDemo && !(input.stripeSecretKey ?? "").startsWith("sk_test_")) {
    return {
      ok: false,
      reason: "demo_live_mode_blocked",
      message: "The demo store only runs in Stripe test mode.",
    };
  }
  if (!input.stripeConnectAccountId || input.stripeOnboardingComplete !== true) {
    return {
      ok: false,
      reason: "stripe_not_ready",
      message: "This store can't take payments yet. Please check back soon.",
    };
  }
  return { ok: true };
}

export interface SessionOrder {
  id: string;
  tenantId: string;
  currency: string;
  items: { name: string; price: number; quantity: number }[];
  /** Coupon amount taken off, major units (Order.discountAmount). */
  discountAmount: number;
}

export interface SessionParamsResult {
  params: Stripe.Checkout.SessionCreateParams;
  subtotalMinor: number;
  discountMinor: number;
  netMinor: number;
  applicationFeeMinor: number;
}

export function buildCheckoutSessionParams(input: {
  order: SessionOrder;
  connectAccountId: string;
  origin: string;
  customerEmail?: string;
  /**
   * Stripe Customer carrying the cart's shipping address (Module 8 audit M3). When present Checkout
   * calculates tax from Customer.shipping (spec 8.2: the shipping jurisdiction) and customer_email
   * is omitted (mutually exclusive with `customer`).
   */
  stripeCustomerId?: string;
  /** Stripe coupon id covering order.discountAmount (created by the caller), if any. */
  couponId?: string;
}): SessionParamsResult {
  const { order, connectAccountId, origin } = input;
  const currency = order.currency.toLowerCase();

  const lineMinor = order.items.map((i) => toMinorUnits(i.price, order.currency));
  const subtotalMinor = order.items.reduce((s, i, idx) => s + lineMinor[idx] * i.quantity, 0);
  const discountMinor = Math.min(toMinorUnits(order.discountAmount, order.currency), subtotalMinor);
  const netMinor = subtotalMinor - discountMinor;
  const applicationFeeMinor = computeApplicationFeeMinor(netMinor);

  const params: Stripe.Checkout.SessionCreateParams = {
    mode: "payment",
    client_reference_id: order.id,
    line_items: order.items.map((i, idx) => ({
      quantity: i.quantity,
      price_data: {
        currency,
        unit_amount: lineMinor[idx],
        tax_behavior: "exclusive",
        product_data: { name: i.name },
      },
    })),
    payment_intent_data: {
      transfer_data: { destination: connectAccountId },
      // SAME create call as transfer_data (SRS 5.2.6). Stripe rejects/ignores a 0 fee, so omit it.
      ...(applicationFeeMinor > 0 ? { application_fee_amount: applicationFeeMinor } : {}),
      // Refund/dispute events carry the PaymentIntent, not the Session, so tag it for 8.4/8.5.
      metadata: { orderId: order.id, tenantId: order.tenantId },
    },
    automatic_tax: { enabled: true },
    // Tax location: the Customer's shipping address when we could build one (stripeCustomerId);
    // otherwise Checkout collects a billing address and Stripe Tax falls back to that.
    billing_address_collection: "required",
    success_url: `${origin}/checkout/success?orderId=${encodeURIComponent(order.id)}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/checkout`,
  };
  if (input.stripeCustomerId) {
    params.customer = input.stripeCustomerId;
    // Required-ish with automatic_tax + an existing customer; shipping stays the tax source.
    params.customer_update = { address: "auto" };
  } else if (input.customerEmail) {
    params.customer_email = input.customerEmail;
  }
  if (input.couponId && discountMinor > 0) params.discounts = [{ coupon: input.couponId }];

  return { params, subtotalMinor, discountMinor, netMinor, applicationFeeMinor };
}

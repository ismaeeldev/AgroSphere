// Module 8.2 (SRS 5.2.5 / 5.2.6) — PURE helpers for the Stripe Checkout Session: minor-unit math,
// the Stripe-fee pass-through (NO platform take rate; the file name is historical), the pre-Stripe gate
// (onboarding + demo live-mode lock) and the Session-params builder. No I/O, so every rule here is
// unit-testable without a Stripe key or a database.
import type Stripe from "stripe";
import { estimateStripeFeeMinor } from "@/lib/payments/stripe-fee";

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
 * Application fee = Stripe's processing fee for this charge, passed through at cost (zero markup), computed
 * ONCE against the summed net amount in minor units (never per line). Stripe Tax is added by Stripe after this
 * point, so the base is the pre-tax net; the exact fee on the tax part is reconciled after payment
 * (lib/payments/fee-reconcile.ts). Free orders (net 0) have no fee.
 */
export function computeApplicationFeeMinor(netMinor: number, currency: string): number {
  return estimateStripeFeeMinor(netMinor, currency);
}

export type CheckoutGateReason = "stripe_not_ready" | "demo_live_mode_blocked" | "store_closed";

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
  /** SF-C: Tenant.storeClosedMessage; non-empty = the tenant closed the store, no new payment may start. */
  storeClosedMessage?: string | null;
}): CheckoutGateResult {
  if (input.storeClosedMessage) return { ok: false, reason: "store_closed", message: input.storeClosedMessage };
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
  items: { name: string; price: number; quantity: number; taxCode?: string | null }[];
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

/**
 * F-2418: the store name as the card-statement suffix, so a farmer recognises the line. Stripe allows letters, digits and spaces only (no < >  ' " *),
 * at most 22 characters, at least one letter. Returns undefined when nothing usable is left (the platform descriptor is then used alone).
 */
export function statementDescriptorSuffix(storeName: string): string | undefined {
  const plain = storeName.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().toUpperCase().slice(0, 22).trim();
  return plain.length >= 2 && /[A-Z]/.test(plain) ? plain : undefined;
}

/** F-203: Checkout Session lifetime. The discount hold window in stripe-session.ts is this plus a small margin. */
export const CHECKOUT_SESSION_TTL_MS = 60 * 60 * 1000;

export function buildCheckoutSessionParams(input: {
  order: SessionOrder;
  /** Unix seconds. Derived from the ORDER (not the clock) by the caller so a retry with the same idempotency key sends identical params. Default: now + TTL. */
  expiresAtUnix?: number;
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
  /** Fingerprint of the checkout request (cart + address + code + license), compared on retry. Always written. */
  fingerprint: string;
  /** The store name; becomes the card-statement suffix (F-2418). */
  storeName?: string;
}): SessionParamsResult {
  const { order, connectAccountId, origin } = input;
  const currency = order.currency.toLowerCase();

  const lineMinor = order.items.map((i) => toMinorUnits(i.price, order.currency));
  const subtotalMinor = order.items.reduce((s, i, idx) => s + lineMinor[idx] * i.quantity, 0);
  const discountMinor = Math.min(toMinorUnits(order.discountAmount, order.currency), subtotalMinor);
  const netMinor = subtotalMinor - discountMinor;
  const applicationFeeMinor = computeApplicationFeeMinor(netMinor, order.currency);

  const params: Stripe.Checkout.SessionCreateParams = {
    mode: "payment",
    client_reference_id: order.id,
    // Session-level metadata: tenantId + orderId + fingerprint are ALWAYS present (never empty - Stripe drops empty values).
    metadata: { tenantId: order.tenantId, orderId: order.id, fingerprint: input.fingerprint || "none" },
    line_items: order.items.map((i, idx) => ({
      quantity: i.quantity,
      price_data: {
        currency,
        unit_amount: lineMinor[idx],
        tax_behavior: "exclusive",
        product_data: { name: i.name, ...(i.taxCode && /^txcd_[0-9]{8}$/.test(i.taxCode) ? { tax_code: i.taxCode } : {}) },
      },
    })),
    payment_intent_data: {
      transfer_data: { destination: connectAccountId },
      // F-2419: the SELLER is the merchant of record (Terms 6). on_behalf_of makes the connected account the settlement merchant on the card statement and for
      // Stripe's seller-facing rules, while the platform keeps its role as software provider; funds still go to the connected account through transfer_data.
      on_behalf_of: connectAccountId,
      ...(input.storeName && statementDescriptorSuffix(input.storeName) ? { statement_descriptor_suffix: statementDescriptorSuffix(input.storeName) } : {}),
      // SAME create call as transfer_data (SRS 5.2.6): the Stripe processing fee at cost. Stripe rejects/ignores a 0 fee, so omit it.
      ...(applicationFeeMinor > 0 ? { application_fee_amount: applicationFeeMinor } : {}),
      // Refund/dispute events carry the PaymentIntent, not the Session, so tag it for 8.4/8.5.
      metadata: { orderId: order.id, tenantId: order.tenantId },
    },
    // PAY-14: Stripe requires the liable party whenever on_behalf_of is set. The seller is the merchant of record (F-2419), so the connected account is liable.
    automatic_tax: { enabled: true, liability: { type: "account", account: connectAccountId } },
    // Tax location: the Customer's shipping address when we could build one (stripeCustomerId);
    // otherwise Checkout collects a billing address and Stripe Tax falls back to that.
    billing_address_collection: "required",
    success_url: `${origin}/checkout/success?orderId=${encodeURIComponent(order.id)}&session_id={CHECKOUT_SESSION_ID}`,
    // F-2401: the order id rides on the return so the checkout page can release that attempt (releaseCancelledCheckout).
    cancel_url: `${origin}/checkout?payment=cancelled&order=${encodeURIComponent(order.id)}`,
    // F-203: an explicit short lifetime (Stripe's minimum is 30 min) so an abandoned session stops holding a coupon use or a pending order.
    expires_at: input.expiresAtUnix ?? Math.floor(Date.now() / 1000) + Math.round(CHECKOUT_SESSION_TTL_MS / 1000),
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

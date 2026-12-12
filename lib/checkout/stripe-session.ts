import { clearPurchasedFromCart } from "@/lib/cart/purge-purchased";
import { snapshotLots } from "@/lib/orders/snapshot-lot";
import { Prisma } from "@prisma/client";
import { isOrderAmountTooLarge } from "@/lib/checkout/order-limits";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";
import { withTenantContext } from "@/lib/auth-db";
import { getStripe } from "@/lib/stripe/client";
import type Stripe from "stripe";
import { WEBHOOK_ALERT_ACTIONS } from "@/lib/stripe/webhook-guards";
import { readAnonymousId } from "@/lib/guest-identity";
import { linkDiagnosisToOrder } from "@/lib/diagnosis/outcome";
import { resolveIsoCountry } from "@/lib/checkout/country";
import { chargedUnitPrice, volumeUnitPriceOrNull } from "@/lib/pricing/volume-pricing";
import { priceCheckoutLines, type CheckoutLine } from "@/lib/checkout/cart";
import { readCheckoutBundleLines } from "@/lib/bundles/server";
import { transitionOrderStatus } from "@/lib/orders/state-machine";
import { redeemDiscountCode, releaseUnpaidOrderRedemption } from "@/lib/discounts/redemption";
import { belowMinimumOrder, minimumOrderMessage } from "@/lib/store-policies/shared";
import { sendOrderConfirmationEmail, customerOrderUrl } from "@/lib/notifications/order-confirmation";
import { checkoutFingerprint, checkoutStructure } from "@/lib/checkout/fingerprint";
import { allocateBundleUnitPrices, collapseBundleLines } from "@/lib/bundles/shared";
import {
  assessCheckoutGate,
  buildCheckoutSessionParams,
  CHECKOUT_SESSION_TTL_MS,
  computeApplicationFeeMinor,
  currencyExponent,
  fromMinorUnits,
  toMinorUnits,
  type CheckoutGateReason,
} from "@/lib/checkout/take-rate";

// Module 8.2 (SRS 5.2, 5.2.5, 5.2.6, 4.3.4) — the real body of create-session's
// createTenantCheckoutSession. Sequence (order is load-bearing under retry):
//   a. idempotency lookup FIRST  b. gate (onboarding + demo lock)  c/d. Order + OrderItems (pending)
//   e. Stripe Session (destination charge, application_fee_amount on the SAME call, Stripe Tax)
//   f. store the session id.

const ROOT_DOMAIN = process.env.ROOT_DOMAIN || "localhost:3000";

export class CheckoutUnavailableError extends Error {
  constructor(
    public readonly reason: CheckoutGateReason,
    message: string
  ) {
    super(message);
    this.name = "CheckoutUnavailableError";
  }
}

/**
 * Stripe error types that will fail identically on every retry (bad card/params/permissions/auth)
 * versus transient ones (rate limit, connectivity, Stripe-side 5xx). Unknown errors stay retryable.
 */
const NON_RETRYABLE_STRIPE_TYPES = new Set([
  "StripeCardError",
  "StripeInvalidRequestError",
  "StripePermissionError",
  "StripeAuthenticationError",
  "StripeIdempotencyError",
]);
export function isRetryableStripeError(err: unknown): boolean {
  const type = (err as { type?: string } | null)?.type;
  return !(typeof type === "string" && NON_RETRYABLE_STRIPE_TYPES.has(type));
}

/** Cart can't be priced: mixed currencies or a currency Stripe minor-unit math doesn't support. -> HTTP 400. */
export class CheckoutCurrencyError extends Error {
  constructor(
    public readonly code: "mixed_currency" | "unsupported_currency",
    message: string
  ) {
    super(message);
    this.name = "CheckoutCurrencyError";
  }
}

/** SF2: the cart is below the tenant's minimum order (net of coupon, before tax). -> HTTP 400 below_minimum_order. */
/** F-2100: the cart total is above what an order can store (Decimal(10,2)); refused with a 400, never a 500. */
export class CheckoutTotalTooLargeError extends Error {
  constructor() {
    super("This order is above the maximum order value. Please split it into smaller orders.");
    this.name = "CheckoutTotalTooLargeError";
  }
}

export class CheckoutMinimumError extends Error {
  constructor(
    public readonly minimum: number,
    public readonly shortBy: number,
    public readonly currency: string
  ) {
    super(minimumOrderMessage(minimum, shortBy, (n) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n); } catch { return `${currency} ${n.toFixed(2)}`; } }));
    this.name = "CheckoutMinimumError";
  }
}

/**
 * A-004: the net amount to charge is below the smallest amount a card payment can be (Stripe: amount_too_small, 0.50 USD) - typically a large
 * coupon on a small cart. Used to surface as "payment_unavailable, contact the store"; now a precise, actionable 400 charge_too_small.
 */
export class CheckoutChargeTooSmallError extends Error {
  constructor(public readonly currency: string) {
    super("The order total after discounts is below the minimum amount that can be paid by card. Add an item or use a smaller discount.");
    this.name = "CheckoutChargeTooSmallError";
  }
}

/** The discount's remaining uses are all held by other unpaid checkout sessions (or it is spent). -> HTTP 400. */
export class DiscountHeldError extends Error {
  constructor(public readonly reason: "usage_limit_reached" | "customer_limit_reached") {
    super(`discount unavailable: ${reason}`);
    this.name = "DiscountHeldError";
  }
}

// F-203: a Checkout Session now carries an explicit expires_at (CHECKOUT_SESSION_TTL_MS); a pending order older than that plus a margin
// no longer holds a discount use (a session that somehow outlives it is still guarded at redemption time).
const PENDING_HOLD_WINDOW_MS = CHECKOUT_SESSION_TTL_MS + 10 * 60 * 1000;

/**
 * Counts unpaid, unexpired orders already carrying this discount (plus redemptions already
 * consumed) against the global / per-customer limits, so a limited code can't be held by more
 * sessions than it has uses left. Serialised per discount with a transaction-scoped advisory lock.
 */
async function assertDiscountHoldAvailable(tx: Prisma.TransactionClient, tenantId: string, discountId: string, customerId: string) {
  const lockKey = `discount-hold:${discountId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
  const d = await tx.discount.findFirst({
    where: { id: discountId, tenantId },
    select: { usageLimitGlobal: true, usageLimitPerCustomer: true, redemptionsUsed: true },
  });
  if (!d) return;
  const since = new Date(Date.now() - PENDING_HOLD_WINDOW_MS);
  if (d.usageLimitGlobal !== null) {
    const held = await tx.order.count({ where: { tenantId, discountId, status: "pending", createdAt: { gt: since } } });
    if (d.redemptionsUsed + held >= d.usageLimitGlobal) throw new DiscountHeldError("usage_limit_reached");
  }
  if (d.usageLimitPerCustomer !== null) {
    const used = await tx.discountRedemption.count({ where: { discountId, customerId } });
    const held = await tx.order.count({ where: { tenantId, discountId, customerId, status: "pending", createdAt: { gt: since } } });
    if (used + held >= d.usageLimitPerCustomer) throw new DiscountHeldError("customer_limit_reached");
  }
}

export class CheckoutSessionError extends Error {
  readonly retryable: boolean;
  constructor(message: string, options?: { cause?: unknown; retryable?: boolean }) {
    super(message, options);
    this.name = "CheckoutSessionError";
    this.retryable = options?.retryable ?? true;
  }
}

export interface CreateTenantCheckoutSessionParams {
  tenantId: string;
  cartId: string;
  customerId: string;
  applicatorLicenseRef?: string;
  applicatorLicenceIssuer?: string | null;
  termsVersion?: string | null; // F-1079
  applicatorLicenceExpiry?: Date | null;
  /** SF2: optional customer tax ID / GST number, printed on the invoice. Already validated by the route. */
  customerTaxId?: string;
  discountId?: string;
  /** Module 12.4: informational group-order breakdown (already sanitised by the route). */
  groupOrderMembers?: unknown;
  idempotencyKey: string;
}

function tenantOrigin(subdomain: string): string {
  const scheme = ROOT_DOMAIN.startsWith("localhost") || ROOT_DOMAIN.startsWith("127.") ? "http" : "https";
  return `${scheme}://${subdomain}.${ROOT_DOMAIN}`;
}

const orderSelect = {
  id: true,
  tenantId: true,
  customerId: true,
  status: true,
  currency: true,
  total: true,
  discountAmount: true,
  stripeCheckoutSessionId: true,
  createdAt: true,
  shippingAddress: true,
  items: {
    orderBy: { id: "asc" as const },
    select: { productId: true, name: true, price: true, quantity: true, bundleId: true, bundleQuantity: true, bundleUnitPrice: true, bundleName: true, product: { select: { taxCode: true } } },
  },
} satisfies Prisma.OrderSelect;

type ExistingOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

/** Structure + fingerprint of the customer's CURRENT cart (null when the cart is gone / empty). */
async function readCartFingerprint(
  tx: Prisma.TransactionClient,
  p: { tenantId: string; cartId: string; customerId: string; discountId?: string; applicatorLicenseRef?: string; customerTaxId?: string }
): Promise<{ structure: string; fingerprint: string } | null> {
  const cart = await tx.cart.findFirst({
    where: { id: p.cartId, tenantId: p.tenantId, customerId: p.customerId },
    select: { shippingAddress: true, items: { select: { productId: true, quantity: true } } },
  });
  if (!cart) return null;
  const bundles = await tx.bundleCartItem.findMany({ where: { cartId: p.cartId, tenantId: p.tenantId }, select: { bundleId: true, quantity: true } });
  if (cart.items.length === 0 && bundles.length === 0) return null;
  const structure = checkoutStructure({ address: cart.shippingAddress, lines: cart.items, bundles });
  return { structure, fingerprint: checkoutFingerprint(structure, p.discountId, p.applicatorLicenseRef, p.customerTaxId) };
}

/** Same structure computed from an existing Order's own snapshot (for orders without a Session yet). */
function orderStructure(o: ExistingOrder): string {
  const bundles = new Map<string, number>();
  for (const i of o.items) if (i.bundleId) bundles.set(i.bundleId, i.bundleQuantity ?? 0);
  return checkoutStructure({
    address: o.shippingAddress,
    lines: o.items.filter((i) => !i.bundleId).map((i) => ({ productId: i.productId, quantity: i.quantity })),
    bundles: [...bundles].map(([bundleId, quantity]) => ({ bundleId, quantity })),
  });
}

/**
 * Expire a Stripe Session we no longer want payable. "complete" means it was paid in the meantime
 * (the caller must NOT cancel the order); "error" means we could not tell (caller must not proceed
 * to create a second payable Session).
 */
async function expireStripeSession(sessionId: string): Promise<"expired" | "complete" | "error"> {
  const stripe = getStripe();
  try {
    await stripe.checkout.sessions.expire(sessionId);
    return "expired";
  } catch (err) {
    try {
      const s = await stripe.checkout.sessions.retrieve(sessionId);
      if (s.status === "expired") return "expired";
      if (s.status === "complete") return "complete";
    } catch {
      /* fall through */
    }
    console.error("[checkout] could not expire Stripe session", { sessionId, message: (err as { message?: string })?.message });
    return "error";
  }
}

/**
 * Cancels a still-pending order we are replacing/abandoning (system initiator, 6.5's gate), frees its
 * idempotency key, and returns any stray unpaid redemption. Locks the row so it serialises against a
 * racing payment confirmation: "kept" = the order is no longer pending/cancelled (e.g. just paid).
 */
async function abandonPendingOrder(tenantId: string, orderId: string): Promise<"cancelled" | "kept"> {
  return withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ status: string }[]>`
      SELECT status::text AS status FROM "Order" WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
    `;
    const status = locked[0]?.status;
    if (!status) return "cancelled";
    if (status === "pending") {
      const r = await transitionOrderStatus(orderId, "cancelled", { initiator: "system", tenantId }, tx);
      if (!r.success) throw new Error(`abandon order ${orderId} failed: ${r.error}`);
    } else if (status !== "cancelled") {
      return "kept";
    }
    await releaseUnpaidOrderRedemption(orderId, tx);
    await tx.order.updateMany({ where: { id: orderId, tenantId }, data: { checkoutIdempotencyKey: null } });
    return "cancelled";
  });
}

/**
 * F-2401: the shopper tapped "Back to store" on Stripe Checkout. The attempt is abandoned at once: the Session is expired and the still-pending
 * order cancelled (frees its coupon hold). Only the owning customer can release an order. If Stripe reports the Session paid, or cannot be
 * expired, the order is left alone ("kept"). Idempotent.
 */
export async function releaseCancelledCheckout(tenantId: string, customerId: string, orderId: string): Promise<"cancelled" | "kept" | "none"> {
  const row = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id: orderId, tenantId, customerId }, select: { status: true, stripeCheckoutSessionId: true } })
  );
  if (!row) return "none";
  if (row.status !== "pending") return "kept";
  if (row.stripeCheckoutSessionId) {
    const exp = await expireStripeSession(row.stripeCheckoutSessionId);
    if (exp !== "expired") return "kept";
  }
  return (await abandonPendingOrder(tenantId, orderId)) === "cancelled" ? "cancelled" : "kept";
}

/** F-2404: the payment webhook parked this order for this Session (an amount mismatch audit row exists). */
export async function hasAmountMismatchAlert(tenantId: string, orderId: string, sessionId: string): Promise<boolean> {
  const row = await withTenantContext(tenantId, (tx) =>
    tx.auditLog.findFirst({
      where: { tenantId, targetType: "Order", targetId: orderId, action: WEBHOOK_ALERT_ACTIONS.AMOUNT_MISMATCH, metadata: { path: ["sessionId"], equals: sessionId } },
      select: { id: true },
    })
  );
  return row !== null;
}

/** Deletes an order that never got a Stripe Session (nothing external references it). */
async function deleteSessionlessOrder(tenantId: string, orderId: string): Promise<void> {
  await withTenantContext(tenantId, async (tx) => {
    await tx.orderItem.deleteMany({ where: { orderId, order: { stripeCheckoutSessionId: null, status: "pending" } } });
    await tx.order.deleteMany({ where: { id: orderId, tenantId, stripeCheckoutSessionId: null, status: "pending" } });
  });
}

/**
 * Fully discounted cart (net 0): no Stripe Session (Stripe has nothing to charge). The order is
 * confirmed directly in ONE transaction: row lock -> discount redemption -> pending -> payment_confirmed
 * (6.5's gate does the stock decrement + audit row) -> clear the purchased cart lines. A second call
 * finds the order no longer pending and does nothing (no double decrement / redemption / audit).
 * A redemption that fails (the code ran out) REJECTS the order rather than giving it away free.
 */
async function confirmFreeOrder(tenantId: string, orderId: string): Promise<{ changed: boolean; status: string }> {
  const out = await withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ status: string; discountId: string | null; customerId: string }[]>`
      SELECT status::text AS status, "discountId", "customerId" FROM "Order"
      WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
    `;
    const o = locked[0];
    if (!o) throw new Error("free order vanished");
    if (o.status !== "pending") return { changed: false, status: o.status };
    if (o.discountId) {
      const r = await redeemDiscountCode(o.discountId, o.customerId, orderId, tx);
      if (!r.success) throw new DiscountHeldError(r.reason ?? "usage_limit_reached");
    }
    const t = await transitionOrderStatus(orderId, "payment_confirmed", { initiator: "system", tenantId }, tx);
    if (!t.success) throw new Error(`free order confirm failed for ${orderId}: ${t.error}`);
    await clearPurchasedFromCart(tx, tenantId, o.customerId, orderId); // F-2405: only what was ordered
    return { changed: t.changed === true, status: String(t.status ?? "payment_confirmed") };
  });
  if (out.changed) {
    // After commit, best effort (same as the webhook path): never undo or fail the confirmed order.
    try {
      const o = await withTenantContext(tenantId, (tx) =>
        tx.order.findFirst({
          where: { id: orderId, tenantId },
          select: {
            subtotal: true, total: true, currency: true, discountAmount: true, tax: true, shippingAddress: true,
            customer: { select: { email: true, name: true, emailVerified: true } },
            tenant: { select: { name: true, subdomain: true } },
            items: { select: { name: true, price: true, quantity: true } },
          },
        })
      );
      if (o) {
        await sendOrderConfirmationEmail({
          orderId,
          customerEmail: o.customer.email,
          customerName: o.customer.name,
          emailVerified: o.customer.emailVerified !== null, // F-213
          tenantName: o.tenant.name,
          oversold: out.status === "payment_confirmed_oversold",
          currency: o.currency,
          items: o.items.map((i) => ({ name: i.name, price: Number(i.price), quantity: i.quantity })),
          subtotal: Number(o.subtotal),
          discountAmount: Number(o.discountAmount),
          tax: Number(o.tax),
          total: Number(o.total),
          shippingAddress: (o.shippingAddress ?? {}) as Record<string, unknown>,
          invoicePdfUrl: undefined,
          orderUrl: customerOrderUrl(o.tenant.subdomain, orderId),
        });
      }
    } catch (err) {
      console.error("[checkout] free-order confirmation email failed", orderId, (err as Error)?.message);
    }
  }
  return out;
}

export async function createStripeCheckoutSession(
  params: CreateTenantCheckoutSessionParams,
  attempt = 1
): Promise<{ checkoutUrl: string; orderId: string }> {
  const { applicatorLicenceIssuer, applicatorLicenceExpiry, termsVersion } = params;
  const { tenantId, cartId, customerId, applicatorLicenseRef, discountId, idempotencyKey, groupOrderMembers, customerTaxId } = params;
  const successPath = (orderId: string) => `/checkout/success?orderId=${encodeURIComponent(orderId)}`;

  // ---- a. Idempotency lookup FIRST ----------------------------------------------------------
  let order: ExistingOrder | null = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { tenantId, customerId, checkoutIdempotencyKey: idempotencyKey }, select: orderSelect })
  );

  // Set when the stored Session expired unpaid: a new Session is created for the SAME pending order.
  let reopenFrom: string | null = null;
  if (order) {
    const found = order;
    // What the customer is asking for NOW. The client attempt key covers cart contents + code but NOT
    // the address, so a retry with the same key may be for a different request: compare fingerprints.
    const now = await withTenantContext(tenantId, (tx) =>
      readCartFingerprint(tx, { tenantId, cartId, customerId, discountId, applicatorLicenseRef, customerTaxId })
    );
    const releaseKey = () =>
      withTenantContext(tenantId, (tx) =>
        tx.order.updateMany({ where: { id: found.id, tenantId }, data: { checkoutIdempotencyKey: null } })
      );
    if (found.stripeCheckoutSessionId) {
      // A retry of a request already fully processed: never a second Order or Stripe create.
      const stripe = getStripe();
      const session = await stripe.checkout.sessions.retrieve(found.stripeCheckoutSessionId);
      const stale = now !== null && session.metadata?.fingerprint !== now.fingerprint;
      if (session.status === "complete") {
        // A-003: a COMPLETE Session whose order is DEAD (the delayed payment failed, or it was cancelled / refunded) must not answer a
        // retry of the same attempt key with a success URL: the customer would sit on /checkout/success for an order that will never
        // be paid. Release the key and build a fresh order + Session below. A pending/paid order keeps the success answer (the
        // payment webhook may simply not have landed yet).
        if (found.status === "payment_failed" || found.status === "cancelled" || found.status === "refunded") {
          await releaseKey();
          order = null;
        } else if (found.status === "pending" && (await hasAmountMismatchAlert(tenantId, found.id, session.id))) {
          // F-2404: the webhook parked this Session because the amounts did not match. A retry must not show the success page for it.
          throw new CheckoutSessionError("We received a payment for this order that our team is reviewing. You will hear from the store; please do not pay again.", { retryable: false });
        } else {
          return { checkoutUrl: session.url ?? successPath(found.id), orderId: found.id };
        }
      } else if (session.status === "expired") {
        // Module 8 audit M1: an expired Session has no url — never answer with a success URL for an
        // unpaid order. Pending + same request -> fresh Session on the same order. Stale request, or an
        // order already cancelled (expiry webhook) -> release the key and build a fresh Order below.
        if (found.status === "pending" && !stale) {
          reopenFrom = found.stripeCheckoutSessionId;
        } else {
          if (found.status === "pending" && (await abandonPendingOrder(tenantId, found.id)) === "kept") {
            return { checkoutUrl: successPath(found.id), orderId: found.id };
          }
          await releaseKey();
          order = null;
        }
      } else {
        // status "open": reuse only when the order is still live, the request is unchanged, and the
        // Session is not about to lapse (a farmer redirected onto a dying page loses the payment).
        const lapsing = typeof session.expires_at === "number" && session.expires_at * 1000 < Date.now() + 60_000;
        if (found.status === "pending" && !stale && !lapsing && session.url) {
          return { checkoutUrl: session.url, orderId: found.id };
        }
        const exp = await expireStripeSession(session.id);
        if (exp === "complete") return { checkoutUrl: successPath(found.id), orderId: found.id };
        if (exp === "error") throw new CheckoutSessionError("Could not retire the previous Checkout Session.", { retryable: true });
        if (found.status === "pending" && !stale) {
          reopenFrom = session.id; // same order, fresh Session
        } else {
          if (found.status === "pending" && (await abandonPendingOrder(tenantId, found.id)) === "kept") {
            return { checkoutUrl: successPath(found.id), orderId: found.id };
          }
          await releaseKey();
          order = null;
        }
      }
    } else if (found.status !== "pending") {
      // No Session: either a cancelled attempt (rebuild) or a fully-discounted order already confirmed.
      if (found.status === "cancelled") {
        await releaseKey();
        order = null;
      } else {
        return { checkoutUrl: successPath(found.id), orderId: found.id };
      }
    } else if (now !== null && orderStructure(found) !== now.structure) {
      // Speculative order from a dead attempt whose cart/address has since changed: nothing external
      // references it, so drop it and rebuild from the current cart.
      await deleteSessionlessOrder(tenantId, found.id);
      order = null;
    }
  }

  // ---- b. Gate: BEFORE any Order write or Stripe call ---------------------------------------
  const tenant = await withTenantContext(tenantId, (tx) =>
    tx.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, subdomain: true, stripeConnectAccountId: true, stripeOnboardingComplete: true, isDemo: true, storeClosedMessage: true },
    })
  );
  if (!tenant) throw new CheckoutUnavailableError("stripe_not_ready", "Store not found.");
  const gate = assessCheckoutGate({
    stripeConnectAccountId: tenant.stripeConnectAccountId,
    stripeOnboardingComplete: tenant.stripeOnboardingComplete,
    isDemo: tenant.isDemo,
    stripeSecretKey: process.env.STRIPE_SECRET_KEY,
    storeClosedMessage: tenant.storeClosedMessage,
  });
  if (!gate.ok) throw new CheckoutUnavailableError(gate.reason, gate.message);
  const connectAccountId = decryptAccountId(tenant.stripeConnectAccountId) as string;

  // ---- c/d. Order + OrderItems FIRST (so order.id can be client_reference_id) ---------------
  // An existing order WITHOUT a session id is an earlier attempt that died between (d) and (f):
  // reuse it (the Stripe key below is derived from its id, so Stripe replays rather than duplicates).
  let createdHere = false;
  if (!order && discountId) {
    // A customer's OTHER still-pending order carrying the same code (an abandoned earlier attempt
    // under a different key) holds a use of it and would block this attempt on its own hold. Retire
    // them first: expire the Session, then cancel the order (frees the hold; never a redemption row).
    const others = await withTenantContext(tenantId, (tx) =>
      tx.order.findMany({ where: { tenantId, customerId, discountId, status: "pending" }, select: { id: true, stripeCheckoutSessionId: true } })
    );
    for (const o of others) {
      if (o.stripeCheckoutSessionId) {
        const exp = await expireStripeSession(o.stripeCheckoutSessionId);
        if (exp !== "expired") continue; // paid meanwhile, or unknown: leave it alone
      }
      await abandonPendingOrder(tenantId, o.id);
    }
  }
  if (!order) {
    try {
      order = await withTenantContext(tenantId, async (tx) => {
        // Cart re-read INSIDE the transaction: snapshots never come from the client. Prices are the
        // cart's current list prices; priceCheckoutLines (Module 6.6) applies the coupon.
        const cart = await tx.cart.findFirst({
          where: { id: cartId, tenantId, customerId },
          select: {
            shippingAddress: true,
            items: {
              orderBy: { createdAt: "asc" },
              select: {
                quantity: true,
                product: { select: { id: true, categoryId: true, name: true, price: true, currency: true, priceBreaks: true, lotNumber: true } },
              },
            },
          },
        });
        // Module 12.4: volume tiers apply only on Standard+ (re-read here, never trusted from the client).
        const planRow = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, minimumOrderAmount: true } });
        const volumeEnabled = planRow?.plan === "standard" || planRow?.plan === "business";
        // Module 12.3: bundle lines (BundleCartItem) re-read INSIDE the tx with live availability.
        const bundleLines = cart ? await readCheckoutBundleLines(tx, tenantId, cartId) : [];
        if (bundleLines.some((b) => !b.availability.available)) throw new Error("createTenantCheckoutSession: bundle no longer available");
        if (!cart || (cart.items.length === 0 && bundleLines.length === 0)) throw new Error("createTenantCheckoutSession: cart missing or empty");
        if (!cart.shippingAddress) throw new Error("createTenantCheckoutSession: cart has no shipping address");

        const currencies = new Set([...cart.items.map((it) => it.product.currency), ...bundleLines.map((b) => b.currency)]);
        if (currencies.size > 1) throw new CheckoutCurrencyError("mixed_currency", "Items in one order must share the same currency.");
        try {
          currencyExponent([...currencies][0]);
        } catch {
          throw new CheckoutCurrencyError("unsupported_currency", "This store's currency isn't supported for online checkout.");
        }

        const lines: (Pick<CheckoutLine, "productId" | "categoryId" | "price" | "quantity"> & { volumeUnitPrice: number | null })[] = cart.items.map((it) => ({
          productId: it.product.id,
          categoryId: it.product.categoryId,
          price: Number(it.product.price),
          quantity: it.quantity,
          volumeUnitPrice: volumeUnitPriceOrNull(Number(it.product.price), it.product.priceBreaks, it.quantity, volumeEnabled),
        }));

        let pricedDiscount = null;
        if (discountId) {
          const d = await tx.discount.findFirst({
            where: { id: discountId, tenantId },
            select: { type: true, value: true, scope: true, scopeIds: true },
          });
          if (d) pricedDiscount = { type: d.type, value: Number(d.value), scope: d.scope, scopeIds: d.scopeIds };
        }
        // Bundle lines join the pricing: a store-wide code discounts them, a product/category-scoped
        // code never does. pricing.lines = item lines (same order as cart.items) then bundle lines.
        const pricing = priceCheckoutLines(
          pricedDiscount,
          lines,
          bundleLines.map((b) => ({ bundleId: b.bundleId, price: b.price, quantity: b.quantity }))
        );
        // Stored only if the coupon actually took something off (otherwise 8.4 would burn a redemption).
        const appliedDiscountId = pricing.couponApplied ? discountId : undefined;
        if (appliedDiscountId) await assertDiscountHoldAvailable(tx, tenantId, appliedDiscountId, customerId);

        // Module 12.4: the unit price actually charged per cart line (volume tier when it won, else list).
        const chargedUnit = cart.items.map((it, i) => chargedUnitPrice(pricing.lines[i].appliedReduction, Number(it.product.price), lines[i].volumeUnitPrice));
        const currency = cart.items[0]?.product.currency ?? bundleLines[0].currency;
        // Bundle lines are charged at Bundle.price x quantity (ONE line), never the constituent sum.
        const subtotalMinor =
          cart.items.reduce((s, it, i) => s + toMinorUnits(chargedUnit[i], currency) * it.quantity, 0) +
          bundleLines.reduce((s, b) => s + toMinorUnits(b.price, currency) * b.quantity, 0);
        if (isOrderAmountTooLarge(fromMinorUnits(subtotalMinor, currency))) throw new CheckoutTotalTooLargeError();
        const discountMinor = Math.min(toMinorUnits(pricing.couponDiscountTotal, currency), subtotalMinor);
        const netMinor = subtotalMinor - discountMinor;
        // SF2: the tenant's minimum order, enforced HERE (server-side, on the real priced net) whatever the client showed.
        const minimum = planRow?.minimumOrderAmount == null ? null : Number(planRow.minimumOrderAmount);
        const minCheck = belowMinimumOrder(fromMinorUnits(netMinor, currency), minimum);
        if (minCheck.below && minimum !== null) throw new CheckoutMinimumError(minimum, minCheck.shortBy, currency);
        // Stripe fee pass-through: ONE rounding, on the summed net, in minor units. Stripe Tax is added by Stripe
        // at Session time; the webhook (8.4) writes the real Order.tax/total and the fee is reconciled to the actual.
        const feeMinor = computeApplicationFeeMinor(netMinor, currency);

        const createdOrder = await tx.order.create({
          data: {
            tenantId,
            customerId,
            subtotal: new Prisma.Decimal(fromMinorUnits(subtotalMinor, currency).toFixed(2)),
            tax: new Prisma.Decimal(0),
            total: new Prisma.Decimal(fromMinorUnits(netMinor, currency).toFixed(2)),
            discountAmount: new Prisma.Decimal(fromMinorUnits(discountMinor, currency).toFixed(2)),
            discountId: appliedDiscountId ?? null,
            currency,
            applicationFeeAmount: new Prisma.Decimal(fromMinorUnits(feeMinor, currency).toFixed(2)),
            stripeFeeEstimateMinor: feeMinor,
            shippingAddress: cart.shippingAddress as Prisma.InputJsonValue,
            // SRS 4.3.4 / 5.14: license ref captured by 7.6's gate, attached to the order.
            applicatorCredentialRef: applicatorLicenseRef ?? null,
            applicatorLicenceIssuer: applicatorLicenceIssuer ?? null,
            applicatorLicenceExpiry: applicatorLicenceExpiry ?? null,
            customerTaxId: customerTaxId ?? null,
            termsVersion: termsVersion ?? null,
            termsAcceptedAt: new Date(),
            checkoutIdempotencyKey: idempotencyKey,
            ...(groupOrderMembers ? { groupOrderMembers: groupOrderMembers as Prisma.InputJsonValue } : {}),
            items: {
              create: [
                ...cart.items.map((it, i) => ({
                  productId: it.product.id,
                  name: it.product.name,
                  // Final unit price actually charged (volume tier snapshot; list price otherwise).
                  price: pricing.lines[i].appliedReduction === "volume" ? new Prisma.Decimal(chargedUnit[i].toFixed(2)) : it.product.price,
                  quantity: it.quantity,
                  lotNumber: it.product.lotNumber ?? null,
                })),
                // One OrderItem per constituent; quantity = perBundleQty x bundles bought (what the
                // 6.5 loop decrements). Rows of one purchase share bundleId + the bundle snapshot.
                ...bundleLines.flatMap((b) => {
                  const unit = allocateBundleUnitPrices(
                    b.price,
                    b.constituents.map((c) => ({ productId: c.productId, price: c.listPrice, quantity: c.quantity }))
                  );
                  return b.constituents.map((c) => ({
                    productId: c.productId,
                    name: c.name,
                    price: new Prisma.Decimal((unit.get(c.productId) ?? 0).toFixed(2)),
                    quantity: c.quantity * b.quantity,
                    bundleId: b.bundleId,
                    bundleQuantity: b.quantity,
                    bundleUnitPrice: new Prisma.Decimal(b.price.toFixed(2)),
                    bundleName: b.name,
                  }));
                }),
              ],
            },
          },
          select: orderSelect,
        });
        await snapshotLots(tx, (createdOrder as { id: string }).id); // F-1001
        return createdOrder;
      });
      createdHere = true;
      // Module 11.3: attribute this order to a recent diagnosis that recommended one of its products. Best effort -
      // an outcome-tracking failure must never fail a checkout.
      try {
        const createdOrderId = (order as { id: string }).id;
        const anonymousId = (await readAnonymousId()) ?? null;
        // F-2454: awaited, so a serverless instance cannot freeze before the write lands. A failure is logged and never fails checkout (Module 11.4).
        await withTenantContext(tenantId, (tx) => linkDiagnosisToOrder(tx, { tenantId, orderId: createdOrderId, customerId, anonymousId })).catch(
          (linkErr: unknown) => console.error("[diagnosis] resultingOrderId link failed", linkErr),
        );
      } catch (linkErr) {
        console.error("[diagnosis] resultingOrderId link failed", linkErr);
      }
    } catch (err) {
      // Two identical requests raced past the lock: the unique index let one win. Re-enter once;
      // step (a) then finds the winner.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && attempt === 1) {
        return createStripeCheckoutSession(params, 2);
      }
      throw err;
    }
  }
  const pendingOrder = order as ExistingOrder;

  // ---- Fully discounted cart: nothing to charge -> no Stripe Session; confirm directly ----------
  if (pendingOrder.status === "pending" && !pendingOrder.stripeCheckoutSessionId && toMinorUnits(Number(pendingOrder.total), pendingOrder.currency) === 0) {
    try {
      await confirmFreeOrder(tenantId, pendingOrder.id);
    } catch (err) {
      if (err instanceof DiscountHeldError) {
        // The code ran out between validation and now: refuse to hand the cart over for free.
        await deleteSessionlessOrder(tenantId, pendingOrder.id).catch((e) => console.error("[checkout] free-order cleanup failed", pendingOrder.id, (e as Error)?.message));
      }
      throw err;
    }
    return { checkoutUrl: successPath(pendingOrder.id), orderId: pendingOrder.id };
  }

  // ---- e. Stripe Session ---------------------------------------------------------------------
  // Stripe key = request key + order id: a retry of the SAME order replays (safe), while a retry
  // after we deleted a failed order gets a fresh key (Stripe would otherwise replay the old Session
  // carrying the deleted order's client_reference_id).
  const stripeKey = reopenFrom
    ? `${idempotencyKey}:${pendingOrder.id}:${reopenFrom}`
    : `${idempotencyKey}:${pendingOrder.id}`;
  let createdSessionId: string | null = null;
  try {
    const stripe = getStripe();
    const customer = await withTenantContext(tenantId, (tx) =>
      tx.user.findFirst({ where: { id: customerId }, select: { email: true } })
    );
    const orderInput = {
      id: pendingOrder.id,
      tenantId,
      currency: pendingOrder.currency,
      discountAmount: Number(pendingOrder.discountAmount),
      items: collapseBundleLines(
        pendingOrder.items.map((i) => ({
          name: i.name,
          price: Number(i.price),
          quantity: i.quantity,
          bundleId: i.bundleId,
          bundleQuantity: i.bundleQuantity,
          bundleUnitPrice: i.bundleUnitPrice == null ? null : Number(i.bundleUnitPrice),
          bundleName: i.bundleName,
          taxCode: i.product?.taxCode ?? null,
        }))
      ),
    };
    // Discounted cart -> a one-off Stripe coupon for the exact amount off, so the Session total
    // matches Order.total and the cart's already-adjusted pricing is never re-derived.
    let couponId: string | undefined;
    const discountMinor = toMinorUnits(orderInput.discountAmount, orderInput.currency);
    if (discountMinor > 0) {
      const coupon = await stripe.coupons.create(
        {
          amount_off: discountMinor,
          currency: orderInput.currency.toLowerCase(),
          duration: "once",
          max_redemptions: 1,
          name: "Discount",
          metadata: { orderId: pendingOrder.id, tenantId },
        },
        { idempotencyKey: `${stripeKey}:coupon` }
      );
      couponId = coupon.id;
    }
    // Tax jurisdiction (spec 8.2 / audit M3): hand Stripe the cart's SHIPPING address through a
    // Customer so Stripe Tax uses it. Needs an ISO country; anything unmappable (or any failure
    // here) falls back to Checkout's own billing-address collection.
    let stripeCustomerId: string | undefined;
    try {
      const a = (pendingOrder.shippingAddress ?? {}) as Record<string, unknown>;
      const country = resolveIsoCountry(a.country);
      const str = (k: string) => (typeof a[k] === "string" && (a[k] as string).trim() ? (a[k] as string).trim() : undefined);
      if (country && str("line1")) {
        const sc = await stripe.customers.create(
          {
            email: customer?.email,
            name: str("fullName"),
            shipping: {
              name: str("fullName") ?? "Customer",
              address: {
                line1: str("line1"),
                line2: str("line2"),
                city: str("city"),
                state: str("region"),
                postal_code: str("postalCode"),
                country,
              },
            },
            metadata: { orderId: pendingOrder.id, tenantId },
          },
          { idempotencyKey: `${stripeKey}:customer` }
        );
        stripeCustomerId = sc.id;
      }
    } catch (custErr) {
      console.error("[checkout] shipping-address customer failed; falling back to billing-address tax", {
        orderId: pendingOrder.id,
        message: (custErr as { message?: string })?.message,
      });
    }
    // Fingerprint of the request this Session answers (cart + address + code + license); a retry compares it.
    const cartFp = await withTenantContext(tenantId, (tx) => readCartFingerprint(tx, { tenantId, cartId, customerId, discountId, applicatorLicenseRef, customerTaxId }));
    const fingerprint = cartFp?.fingerprint ?? checkoutFingerprint(orderStructure(pendingOrder), discountId, applicatorLicenseRef, customerTaxId);
    // Stable per order (a same-key retry must send identical params); a re-opened old order still gets at least 31 minutes (Stripe minimum is 30).
    const expiresAtUnix = Math.max(Math.floor((pendingOrder.createdAt.getTime() + CHECKOUT_SESSION_TTL_MS) / 1000), Math.floor(Date.now() / 1000) + 31 * 60);
    const built = buildCheckoutSessionParams({
      order: orderInput,
      expiresAtUnix,
      fingerprint,
      connectAccountId,
      origin: tenantOrigin(tenant.subdomain),
      customerEmail: customer?.email,
      stripeCustomerId,
      couponId,
      storeName: tenant.name,
    });
    let session: Stripe.Checkout.Session;
    try {
      session = await stripe.checkout.sessions.create(built.params, { idempotencyKey: stripeKey });
    } catch (sessErr) {
      // PAY-15: the shipping address is not a valid tax location for Stripe Tax (missing state/ZIP, unknown city). Do not fail the checkout: retry ONCE with no
      // Customer so Checkout collects a billing address and Stripe Tax uses that (tax stays ON). Different params => a different idempotency key.
      const code = (sessErr as { code?: string })?.code;
      if (code !== "customer_tax_location_invalid" || !stripeCustomerId) throw sessErr;
      console.error("[checkout] shipping address is not a valid tax location; retrying with billing-address tax", { orderId: pendingOrder.id });
      const retry = buildCheckoutSessionParams({
        order: orderInput,
        expiresAtUnix,
        fingerprint,
        connectAccountId,
        origin: tenantOrigin(tenant.subdomain),
        customerEmail: customer?.email,
        stripeCustomerId: undefined,
        couponId,
        storeName: tenant.name,
      });
      session = await stripe.checkout.sessions.create(retry.params, { idempotencyKey: `${stripeKey}:billing-tax` });
    }
    createdSessionId = session.id;
    if (!session.url) throw new Error("Stripe returned a Session with no url");

    // ---- f. Store the session id -------------------------------------------------------------
    const stored = await withTenantContext(tenantId, (tx) =>
      tx.order.updateMany({
        where: { id: pendingOrder.id, tenantId, stripeCheckoutSessionId: reopenFrom },
        // F-2402: a reopened pending order takes the tax ID of this attempt (the order is still unpaid, so the invoice gets the corrected value).
        data: { stripeCheckoutSessionId: session.id, customerTaxId: customerTaxId ?? null },
      })
    );
    if (stored.count !== 1) throw new Error("checkout session id could not be stored on the order");
    return { checkoutUrl: session.url, orderId: pendingOrder.id };
  } catch (err) {
    const e = err as { type?: string; code?: string; message?: string };
    console.error("[checkout] Stripe session creation failed", {
      tenantId,
      cartId,
      customerId,
      orderId: pendingOrder.id,
      idempotencyKey,
      stripeErrorType: e?.type,
      stripeErrorCode: e?.code,
      message: e?.message,
    });
    // Orphan guard: a Session we created but could not record (or whose order we are about to delete)
    // must not stay payable. Mocked/real: best effort; a paid Session is left to the webhook.
    if (createdSessionId) {
      const orphan = createdSessionId;
      await expireStripeSession(orphan).catch((e) => console.error("[checkout] orphan session expire failed", orphan, (e as Error)?.message));
    }
    if (createdHere) {
      // Nothing external references this speculative order (no Session was stored): remove it.
      await withTenantContext(tenantId, async (tx) => {
        await tx.orderItem.deleteMany({ where: { orderId: pendingOrder.id } });
        await tx.order.deleteMany({ where: { id: pendingOrder.id, tenantId, stripeCheckoutSessionId: null } });
      }).catch((cleanupErr) =>
        console.error("[checkout] failed to clean up speculative order", pendingOrder.id, cleanupErr)
      );
    }
    if (e?.code === "amount_too_small") throw new CheckoutChargeTooSmallError(pendingOrder.currency);
    throw new CheckoutSessionError("Could not create the Stripe Checkout Session.", {
      cause: err,
      retryable: isRetryableStripeError(err),
    });
  }
}

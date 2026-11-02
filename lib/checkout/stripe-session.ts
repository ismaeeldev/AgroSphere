import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { getStripe } from "@/lib/stripe/client";
import { readAnonymousId } from "@/lib/guest-identity";
import { linkDiagnosisToOrder } from "@/lib/diagnosis/outcome";
import { resolveIsoCountry } from "@/lib/checkout/country";
import { volumeUnitPriceOrNull } from "@/lib/pricing/volume-pricing";
import { priceCheckoutLines, type CheckoutLine } from "@/lib/checkout/cart";
import { readCheckoutBundleLines } from "@/lib/bundles/server";
import { allocateBundleUnitPrices, collapseBundleLines } from "@/lib/bundles/shared";
import {
  assessCheckoutGate,
  buildCheckoutSessionParams,
  computeApplicationFeeMinor,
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
  status: true,
  currency: true,
  discountAmount: true,
  stripeCheckoutSessionId: true,
  shippingAddress: true,
  items: {
    orderBy: { id: "asc" as const },
    select: { name: true, price: true, quantity: true, bundleId: true, bundleQuantity: true, bundleUnitPrice: true, bundleName: true },
  },
} satisfies Prisma.OrderSelect;

type ExistingOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

export async function createStripeCheckoutSession(
  params: CreateTenantCheckoutSessionParams,
  attempt = 1
): Promise<{ checkoutUrl: string; orderId: string }> {
  const { tenantId, cartId, customerId, applicatorLicenseRef, discountId, idempotencyKey, groupOrderMembers } = params;
  const successPath = (orderId: string) => `/checkout/success?orderId=${encodeURIComponent(orderId)}`;

  // ---- a. Idempotency lookup FIRST ----------------------------------------------------------
  let order: ExistingOrder | null = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { tenantId, customerId, checkoutIdempotencyKey: idempotencyKey }, select: orderSelect })
  );

  // Set when the stored Session expired unpaid: a new Session is created for the SAME pending order.
  let reopenFrom: string | null = null;
  if (order?.stripeCheckoutSessionId) {
    // A retry of a request already fully processed: never a second Order or Stripe create.
    const session = await getStripe().checkout.sessions.retrieve(order.stripeCheckoutSessionId);
    if (session.status === "expired") {
      // Module 8 audit M1: an expired Session has no url — never answer with a success URL for an
      // unpaid order. Pending order -> fresh Session on it; already cancelled (expiry webhook) ->
      // release the idempotency key and build a fresh Order from the cart below.
      if (order.status === "pending") {
        reopenFrom = order.stripeCheckoutSessionId;
      } else {
        const stale = order;
        await withTenantContext(tenantId, (tx) =>
          tx.order.updateMany({ where: { id: stale.id, tenantId }, data: { checkoutIdempotencyKey: null } })
        );
        order = null;
      }
    } else {
      return { checkoutUrl: session.url ?? successPath(order.id), orderId: order.id };
    }
  }

  // ---- b. Gate: BEFORE any Order write or Stripe call ---------------------------------------
  const tenant = await withTenantContext(tenantId, (tx) =>
    tx.tenant.findUnique({
      where: { id: tenantId },
      select: { subdomain: true, stripeConnectAccountId: true, stripeOnboardingComplete: true, isDemo: true },
    })
  );
  if (!tenant) throw new CheckoutUnavailableError("stripe_not_ready", "Store not found.");
  const gate = assessCheckoutGate({
    stripeConnectAccountId: tenant.stripeConnectAccountId,
    stripeOnboardingComplete: tenant.stripeOnboardingComplete,
    isDemo: tenant.isDemo,
    stripeSecretKey: process.env.STRIPE_SECRET_KEY,
  });
  if (!gate.ok) throw new CheckoutUnavailableError(gate.reason, gate.message);
  const connectAccountId = tenant.stripeConnectAccountId as string;

  // ---- c/d. Order + OrderItems FIRST (so order.id can be client_reference_id) ---------------
  // An existing order WITHOUT a session id is an earlier attempt that died between (d) and (f):
  // reuse it (the Stripe key below is derived from its id, so Stripe replays rather than duplicates).
  let createdHere = false;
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
                product: { select: { id: true, categoryId: true, name: true, price: true, currency: true, priceBreaks: true } },
              },
            },
          },
        });
        // Module 12.4: volume tiers apply only on Standard+ (re-read here, never trusted from the client).
        const planRow = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
        const volumeEnabled = planRow?.plan === "standard" || planRow?.plan === "business";
        // Module 12.3: bundle lines (BundleCartItem) re-read INSIDE the tx with live availability.
        const bundleLines = cart ? await readCheckoutBundleLines(tx, tenantId, cartId) : [];
        if (bundleLines.some((b) => !b.availability.available)) throw new Error("createTenantCheckoutSession: bundle no longer available");
        if (!cart || (cart.items.length === 0 && bundleLines.length === 0)) throw new Error("createTenantCheckoutSession: cart missing or empty");
        if (!cart.shippingAddress) throw new Error("createTenantCheckoutSession: cart has no shipping address");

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
        const pricing = priceCheckoutLines(pricedDiscount, lines);
        // Stored only if the coupon actually took something off (otherwise 8.4 would burn a redemption).
        const appliedDiscountId = pricing.couponApplied ? discountId : undefined;

        // Module 12.4: the unit price actually charged per cart line (volume tier when it won, else list).
        const chargedUnit = cart.items.map((it, i) => (pricing.lines[i].appliedReduction === "volume" ? (lines[i].volumeUnitPrice as number) : Number(it.product.price)));
        const currency = cart.items[0]?.product.currency ?? bundleLines[0].currency;
        // Bundle lines are charged at Bundle.price x quantity (ONE line), never the constituent sum.
        const subtotalMinor =
          cart.items.reduce((s, it, i) => s + toMinorUnits(chargedUnit[i], currency) * it.quantity, 0) +
          bundleLines.reduce((s, b) => s + toMinorUnits(b.price, currency) * b.quantity, 0);
        const discountMinor = Math.min(toMinorUnits(pricing.couponDiscountTotal, currency), subtotalMinor);
        const netMinor = subtotalMinor - discountMinor;
        // Take rate: ONE rounding, on the summed net, in minor units. Stripe Tax is added by Stripe
        // at Session time; the webhook (8.4) writes the real Order.tax/total later.
        const feeMinor = computeApplicationFeeMinor(netMinor);

        return tx.order.create({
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
            shippingAddress: cart.shippingAddress as Prisma.InputJsonValue,
            // SRS 4.3.4 / 5.14: license ref captured by 7.6's gate, attached to the order.
            applicatorCredentialRef: applicatorLicenseRef ?? null,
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
      });
      createdHere = true;
      // Module 11.3: attribute this order to a recent diagnosis that recommended one of its products. Best effort -
      // an outcome-tracking failure must never fail a checkout.
      try {
        const createdOrderId = (order as { id: string }).id;
        const anonymousId = (await readAnonymousId()) ?? null;
        // Not awaited (Module 11.4 review): checkout never waits on, or fails because of, outcome tracking.
        void withTenantContext(tenantId, (tx) => linkDiagnosisToOrder(tx, { tenantId, orderId: createdOrderId, customerId, anonymousId })).catch(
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

  // ---- e. Stripe Session ---------------------------------------------------------------------
  // Stripe key = request key + order id: a retry of the SAME order replays (safe), while a retry
  // after we deleted a failed order gets a fresh key (Stripe would otherwise replay the old Session
  // carrying the deleted order's client_reference_id).
  const stripeKey = reopenFrom
    ? `${idempotencyKey}:${pendingOrder.id}:${reopenFrom}`
    : `${idempotencyKey}:${pendingOrder.id}`;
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
          metadata: { orderId: pendingOrder.id },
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
    const built = buildCheckoutSessionParams({
      order: orderInput,
      connectAccountId,
      origin: tenantOrigin(tenant.subdomain),
      customerEmail: customer?.email,
      stripeCustomerId,
      couponId,
    });
    const session = await stripe.checkout.sessions.create(built.params, { idempotencyKey: stripeKey });
    if (!session.url) throw new Error("Stripe returned a Session with no url");

    // ---- f. Store the session id -------------------------------------------------------------
    await withTenantContext(tenantId, (tx) =>
      tx.order.updateMany({
        where: { id: pendingOrder.id, tenantId, stripeCheckoutSessionId: reopenFrom },
        data: { stripeCheckoutSessionId: session.id },
      })
    );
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
    if (createdHere) {
      // Nothing external references this speculative order (no Session was stored): remove it.
      await withTenantContext(tenantId, async (tx) => {
        await tx.orderItem.deleteMany({ where: { orderId: pendingOrder.id } });
        await tx.order.deleteMany({ where: { id: pendingOrder.id, tenantId, stripeCheckoutSessionId: null } });
      }).catch((cleanupErr) =>
        console.error("[checkout] failed to clean up speculative order", pendingOrder.id, cleanupErr)
      );
    }
    throw new CheckoutSessionError("Could not create the Stripe Checkout Session.", {
      cause: err,
      retryable: isRetryableStripeError(err),
    });
  }
}

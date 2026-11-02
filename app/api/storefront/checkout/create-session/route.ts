import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { validateDiscountCode } from "@/lib/discounts";
import { assertNotBlocked, CustomerBlockedError } from "@/lib/customers/block-check";
import { prisma } from "@/lib/prisma";
import { readCheckoutBundleLines } from "@/lib/bundles/server";
import { CheckoutSessionError, CheckoutUnavailableError, createStripeCheckoutSession } from "@/lib/checkout/stripe-session";
import { sanitizeGroupOrderMembers } from "@/lib/pricing/volume-pricing";
import { apiError } from "@/lib/storefront/customer-api";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import {
  applicatorRequiredProductIds,
  findStockConflicts,
  readCheckoutCart,
} from "@/lib/checkout/cart";
import {
  acquireCheckoutLock,
  cacheCheckoutSuccess,
  getCachedCheckoutSuccess,
  releaseCheckoutLock,
} from "@/lib/checkout/idempotency";
import {
  APPLICATOR_LICENSE_MAX_LENGTH,
  IDEMPOTENCY_HEADER,
  isValidIdempotencyKey,
  parseShippingAddress,
  type CheckoutSessionSuccess,
} from "@/lib/checkout/shared";

// ============================================================================================
// POST /api/storefront/checkout/create-session — Module 7.6 (SRS 4.3.4, 5.1.10, 5.23).
//
// THE one place Module 8 inserts the real Stripe Checkout Session creation call (see the
// MODULE 8 INTEGRATION POINT comment on createTenantCheckoutSession below). Everything that must be
// correct BEFORE that call fires is built here, in this order:
//
//   0. withCsrfCheck (Module 3.4) with the REAL tenant subdomain (tenantSubdomainFromRequest — never
//      `null`, which is reserved for tenant-context-free Marketing/Super-Admin routes). It wraps
//      OUTSIDE everything, so a forged cross-origin POST is rejected before any session/DB work.
//   1. Caller: an authenticated storefront CUSTOMER of this subdomain's tenant (no guest checkout).
//   2. Idempotency-Key header (client UUID per checkout ATTEMPT) — required. A cached SUCCESS for
//      the same (tenant, customer, key) is replayed; failures are never cached (lib/checkout/
//      idempotency.ts's SUCCESS-ONLY rule). An in-flight duplicate gets a retryable 409.
//   3. (a) Re-validate EVERY cart line's CURRENT Product.stock (fresh read, never the cart page's
//      last-seen value) — ALL short lines in ONE 409 `insufficient_stock` response.
//      (b) Applicator license required server-side if ANY line requiresApplicatorCredential —
//      enforced here regardless of what the client's conditional UI rendered or sent.
//      (c) Shipping address validated.
//      (d) discountCode, if present, re-validated SERVER-SIDE via Module 6.6's validateDiscountCode
//      — VALIDATE ONLY. This route never redeems a discount (redemption happens at Module 8's
//      payment_confirmed webhook, in one transaction with transitionOrderStatus).
//   4. All checks passed: createTenantCheckoutSession (stub now, Stripe in Module 8).
//
// ADVISORY, NOT ATOMIC: step 3(a) is a farmer-facing UX gate. Two customers can both pass it for
// the last unit; the exactly-one-succeeds guarantee is Module 6.4's decrementStock inside 6.5's
// transitionOrderStatus at payment confirmation (oversell lands on payment_confirmed_oversold).
// ============================================================================================

export const maxDuration = 10; // SRS 5.9: checkout-session creation has a 10s hard ceiling

// Module 8.2 — the real Stripe Checkout Session creation (destination charge, application_fee_amount
// on the same create call, Stripe Tax) lives in lib/checkout/stripe-session.ts; pure money/gate
// logic in lib/checkout/take-rate.ts. The signature below is Module 7.6's, unchanged.
//
// Handoff notes honoured: Order/OrderItems written via withTenantContext; the request idempotency
// key goes to Stripe (derived with the order id, see stripe-session.ts); success_url is
// /checkout/success?orderId=...; the cart is NOT cleared here (the webhook, 8.3/8.4, clears it);
// checkout is gated on Tenant.stripeOnboardingComplete and the isDemo live-mode lock. The webhook
// half (redeemDiscountCode + transitionOrderStatus in ONE withTenantContext tx, notifications after
// commit, StripeWebhookEvent dedup) is Module 8.4's, not built here.
async function createTenantCheckoutSession(params: {
  tenantId: string;
  cartId: string;
  customerId: string;
  applicatorLicenseRef?: string;
  discountId?: string;
  groupOrderMembers?: unknown;
  idempotencyKey: string;
}): Promise<{ checkoutUrl: string; orderId: string }> {
  return createStripeCheckoutSession(params);
}

async function handler(req: NextRequest): Promise<NextResponse> {
  const resolved = await resolveCheckoutCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  // Module 9.4 (SRS 3.9.0c) - tenant-scoped block gate. FIRST gate after identity: runs before the
  // idempotency replay, any cart read, order creation, or Stripe call. Reads the DB every time.
  try {
    await assertNotBlocked(tenantId, customer.id);
  } catch (err) {
    if (err instanceof CustomerBlockedError) {
      const support = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { supportEmail: true } });
      return apiError(
        403,
        "customer_blocked",
        `This store has restricted new orders on your account. Your past orders are still available in your profile.${support?.supportEmail ? ` Contact ${support.supportEmail} for help.` : " Please contact the store for help."}`,
        false
      );
    }
    throw err;
  }

  const idempotencyKey = req.headers.get(IDEMPOTENCY_HEADER);
  if (!isValidIdempotencyKey(idempotencyKey)) {
    return apiError(
      400,
      "idempotency_key_required",
      `A valid ${IDEMPOTENCY_HEADER} header (a UUID generated per checkout attempt) is required.`
    );
  }

  // ---- Idempotency, part 1: replay a cached SUCCESS (never a failure — none is ever stored) ----
  const cached = await getCachedCheckoutSuccess(tenantId, customer.id, idempotencyKey);
  if (cached) {
    return NextResponse.json(cached, { headers: { "Idempotent-Replayed": "true", "Cache-Control": "no-store" } });
  }

  // ---- Idempotency, part 2: one in-flight attempt per key (double-click's twin waits it out) ----
  const lock = await acquireCheckoutLock(tenantId, customer.id, idempotencyKey);
  if (lock === "held") {
    return apiError(409, "checkout_in_progress", "Your payment is already being set up — please wait a moment.", true);
  }

  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return apiError(400, "validation_error", "The checkout request was malformed. Please refresh and try again.");
    }

    // ---- (a) Stock: fresh read, EVERY short line collected into ONE response ----------------
    const cart = await readCheckoutCart(tenantId, customer.id);
    // Module 12.3: bundle lines live in BundleCartItem; read fresh with live constituent availability.
    const bundleLines = cart ? await withTenantContext(tenantId, (tx) => readCheckoutBundleLines(tx, tenantId, cart.cartId)) : [];
    if (!cart || (cart.lines.length === 0 && bundleLines.length === 0)) {
      return apiError(400, "cart_empty", "Your cart is empty — add a product before checking out.");
    }
    const conflicts = findStockConflicts(cart.lines);
    const bundleConflicts = bundleLines.filter((l) => !l.availability.available);
    if (conflicts.length > 0 || bundleConflicts.length > 0) {
      const n = conflicts.length + bundleConflicts.length;
      return NextResponse.json(
        {
          error: "insufficient_stock",
          message:
            n === 1
              ? "One item in your cart no longer has enough stock. Update it to continue."
              : `${n} items in your cart no longer have enough stock. Update them to continue.`,
          retryable: false,
          items: conflicts,
          bundleItems: bundleConflicts.map((l) => ({
            bundleId: l.bundleId,
            name: l.name,
            requested: l.quantity,
            available: l.availability.maxUnits,
            blocking: l.availability.blocking.map((b) => b.name),
          })),
        },
        { status: 409 }
      );
    }

    if (new Set([...cart.lines.map((l) => l.currency), ...bundleLines.map((l) => l.currency)]).size > 1) {
      return apiError(400, "mixed_currency", "Items in one order must share the same currency.");
    }

    // ---- (b) Applicator license: enforced HERE, whatever the client rendered or sent ----------
    const restrictedIds = applicatorRequiredProductIds(cart.lines);
    const licenseRaw = typeof body.applicatorLicenseRef === "string" ? body.applicatorLicenseRef.trim() : "";
    if (restrictedIds.length > 0) {
      if (!licenseRaw) {
        return NextResponse.json(
          {
            error: "applicator_credential_required",
            message: "A product in your cart requires a valid applicator license. Enter your license reference number to continue.",
            retryable: false,
            productIds: restrictedIds,
          },
          { status: 400 }
        );
      }
      if (licenseRaw.length > APPLICATOR_LICENSE_MAX_LENGTH) {
        return apiError(400, "validation_error", `The license reference can be at most ${APPLICATOR_LICENSE_MAX_LENGTH} characters.`);
      }
    }

    // ---- (c) Shipping address -------------------------------------------------------------
    const address = parseShippingAddress(body.shippingAddress);
    if (!address.ok) {
      return NextResponse.json(
        {
          error: "validation_error",
          message: "Please check the highlighted shipping details.",
          retryable: false,
          fieldErrors: address.fieldErrors,
        },
        { status: 400 }
      );
    }

    // ---- (d) Discount: VALIDATE ONLY (Module 6.6 pre-check). Never redeemed in this route. -----
    let discountId: string | undefined;
    const discountCode = typeof body.discountCode === "string" ? body.discountCode.trim() : "";
    if (discountCode) {
      const result = await validateDiscountCode(tenantId, discountCode, cart.subtotal, customer.id);
      if (!result.valid) {
        // validateDiscountCode's own reason/message, passed through unchanged (not re-derived).
        return NextResponse.json(
          { error: "discount_invalid", valid: false, reason: result.reason, message: result.message, retryable: false },
          { status: 400 }
        );
      }
      discountId = result.discount.id;
    }

    // ---- All checks passed: persist the address with the cart, then the Session stub ---------
    await withTenantContext(tenantId, (tx) =>
      tx.cart.updateMany({
        where: { id: cart.cartId, tenantId, customerId: customer.id },
        data: { shippingAddress: address.data },
      })
    );

    const session: CheckoutSessionSuccess = await createTenantCheckoutSession({
      tenantId,
      cartId: cart.cartId,
      customerId: customer.id,
      applicatorLicenseRef: restrictedIds.length > 0 ? licenseRaw : undefined,
      discountId,
      groupOrderMembers: sanitizeGroupOrderMembers(body.groupOrderMembers) ?? undefined,
      idempotencyKey,
    });

    // SUCCESS — the only outcome ever cached for replay.
    await cacheCheckoutSuccess(tenantId, customer.id, idempotencyKey, session);
    return NextResponse.json(session, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CheckoutUnavailableError) {
      // Gate failure (store not onboarded / demo live-mode lock): clear message, no Stripe call made.
      return apiError(409, err.reason, err.message, false);
    }
    if (err instanceof CheckoutSessionError) {
      // Already logged with tenant/cart/key/Stripe error in stripe-session.ts.
      if (!err.retryable) {
        // Deterministic Stripe rejection (invalid request / card / permission): retrying can't help.
        return apiError(422, "payment_unavailable", "We couldn't start a payment for this order. Nothing was charged. Please contact the store.", false);
      }
      return apiError(502, "payment_provider_error", "We couldn't start your payment. Nothing was charged — please try again.", true);
    }
    console.error("[checkout] create-session failed", err);
    return apiError(500, "internal_error", "We couldn't start your payment. Nothing was charged — please try again.", true);
  } finally {
    // Released on EVERY outcome (success, any failure, a crash) so a retry with the same key
    // re-runs the real checks immediately. The cached success (if any) is what dedups from here on.
    if (lock === "acquired") await releaseCheckoutLock(tenantId, customer.id, idempotencyKey);
  }
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);

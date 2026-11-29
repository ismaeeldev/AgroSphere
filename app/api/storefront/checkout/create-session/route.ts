import { recentFailedPayments, tooManyFailedPayments } from "@/lib/checkout/card-testing";
import { checkRollingLimits, rollingLimitMessage } from "@/lib/checkout/rolling-limit";
import { parseLicenceDetails, licenceFormatProblem } from "@/lib/checkout/licence-format";
import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { validateDiscountCode } from "@/lib/discounts";
import { assertNotBlocked, CustomerBlockedError } from "@/lib/customers/block-check";
import { prisma } from "@/lib/prisma";
import { checkCheckoutRateLimit } from "@/lib/checkout/rate-limit";
import { clientIp } from "@/lib/rate-limit/ip";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { readCheckoutBundleLines } from "@/lib/bundles/server";
import { DISCOUNT_REASON_MESSAGES } from "@/lib/discounts/shared";
import { CheckoutChargeTooSmallError, CheckoutCurrencyError, CheckoutMinimumError, CheckoutSessionError, CheckoutTotalTooLargeError, CheckoutUnavailableError, DiscountHeldError, createStripeCheckoutSession } from "@/lib/checkout/stripe-session";
import { logErr } from "@/lib/payments/log-err";
import { isNulByteDbError } from "@/lib/errors";
import { sanitizeGroupOrderMembers } from "@/lib/pricing/volume-pricing";
import { normaliseTaxId, taxIdError } from "@/lib/tax-id";
import { apiError } from "@/lib/storefront/customer-api";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import {
  applicatorRequiredProductIdsWithBundles,
  checkoutSubtotalWithBundles,
  findCombinedStockConflicts,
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
import { requestBodyHash } from "@/lib/checkout/fingerprint";
import { withErrorHandling } from "@/lib/with-error-handling";
import { currentTermsVersionLabel } from "@/lib/legal-acceptance";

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

export const maxDuration = 30; // F-825: raised from the SRS 5.9 10 s ceiling (cold start + Neon + Stripe could exceed 10 s at the most valuable step); each call keeps its own shorter timeout. DEC-F825 in docs/SRS-DEVIATIONS.md

// Module 8.2 — the real Stripe Checkout Session creation (destination charge, application_fee_amount
// on the same create call, Stripe Tax) lives in lib/checkout/stripe-session.ts; pure money/gate
// logic in lib/checkout/take-rate.ts (Stripe-fee pass-through). The signature below is Module 7.6's, unchanged.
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
  applicatorLicenceIssuer?: string | null;
  applicatorLicenceExpiry?: Date | null;
  customerTaxId?: string;
  termsVersion?: string | null;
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

  // SD-316: an unverified email cannot start checkout (server-enforced; the UI message is a courtesy).
  if (!customer.emailVerified) {
    return apiError(403, "email_not_verified", "Please verify your email address before checking out. Check your inbox for the verification link.", false);
  }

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
  // Body is read once, early: its hash scopes the replay (a changed address must not replay the old session).
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const bodyHash = requestBodyHash(body && typeof body === "object" ? body : null);
  const cached = await getCachedCheckoutSuccess(tenantId, customer.id, idempotencyKey, bodyHash);
  if (cached) {
    return NextResponse.json(cached, { headers: { "Idempotent-Replayed": "true", "Cache-Control": "no-store" } });
  }

  // ---- Module 14.1 rate limit (SRS 5.6 row 10): AFTER auth + the block gate + the idempotent-replay return above (a replay
  // never consumes budget), BEFORE the lock, order creation and Stripe. Distinct from the idempotency cache. ----
  const rl = await checkCheckoutRateLimit(tenantId, customer.id, clientIp(req.headers));
  if (!rl.allowed) return rateLimitedResponse(rl.retryAfterSeconds) as NextResponse;
  // F-1691: an account whose payments keep failing (card testing) cannot start new checkouts for an hour.
  if (tooManyFailedPayments(await recentFailedPayments(tenantId, customer.id))) {
    return NextResponse.json({ error: "too_many_failed_payments", message: "Too many payments were declined recently. Please wait an hour or contact the store before trying again.", retryable: false }, { status: 429, headers: { "Retry-After": "3600", "Cache-Control": "no-store" } });
  }

  // ---- Idempotency, part 2: one in-flight attempt per key (double-click's twin waits it out) ----
  const lock = await acquireCheckoutLock(tenantId, customer.id, idempotencyKey);
  if (lock === "held") {
    return apiError(409, "checkout_in_progress", "Your payment is already being set up — please wait a moment.", true);
  }

  try {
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
    const lineConflicts = findStockConflicts(cart.lines);
    const bundleConflicts = bundleLines.filter((l) => !l.availability.available);
    // A-005: demand summed across loose lines and bundle constituents (each check above only sees one line / one bundle).
    const combined = findCombinedStockConflicts(cart.lines, bundleLines);
    const conflicts = [...lineConflicts, ...combined.items.filter((c) => !lineConflicts.some((x) => x.productId === c.productId))];
    const combinedBundleItems = combined.bundleItems.filter((b) => !bundleConflicts.some((x) => x.bundleId === b.bundleId));
    if (conflicts.length > 0 || bundleConflicts.length > 0 || combinedBundleItems.length > 0) {
      const n = conflicts.length + bundleConflicts.length + combinedBundleItems.length;
      return NextResponse.json(
        {
          error: "insufficient_stock",
          message:
            n === 1
              ? "One item in your cart no longer has enough stock. Update it to continue."
              : `${n} items in your cart no longer have enough stock. Update them to continue.`,
          retryable: false,
          items: conflicts,
          bundleItems: [
            ...bundleConflicts.map((l) => ({
              bundleId: l.bundleId,
              name: l.name,
              requested: l.quantity,
              available: l.availability.maxUnits,
              blocking: l.availability.blocking.map((b) => b.name),
            })),
            ...combinedBundleItems,
          ],
        },
        { status: 409 }
      );
    }

    if (new Set([...cart.lines.map((l) => l.currency), ...bundleLines.map((l) => l.currency)]).size > 1) {
      return apiError(400, "mixed_currency", "Items in one order must share the same currency.");
    }

    // ---- (b) Applicator license: enforced HERE, whatever the client rendered or sent ----------
    const restrictedIds = applicatorRequiredProductIdsWithBundles(cart.lines, bundleLines); // F-2137: bundles count too
    // SRS 5.23 names this request field `applicatorCredentialRef`; the build (Module 7.6) calls it `applicatorLicenseRef`. Both are accepted.
    const licenseField = body.applicatorLicenseRef ?? body.applicatorCredentialRef;
    const licenseRaw = typeof licenseField === "string" ? licenseField.trim() : "";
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
      const licenceProblem = licenseRaw.length <= APPLICATOR_LICENSE_MAX_LENGTH ? licenceFormatProblem(licenseRaw) : null;
      if (licenceProblem) return apiError(400, "validation_error", licenceProblem);
      if (licenseRaw.length > APPLICATOR_LICENSE_MAX_LENGTH) {
        return apiError(400, "validation_error", `The license reference can be at most ${APPLICATOR_LICENSE_MAX_LENGTH} characters.`);
      }
    }

    // F-214: optional issuer + expiry; an expired licence is refused.
    const licenceDetails = parseLicenceDetails(body.applicatorLicenceIssuer, body.applicatorLicenceExpiry);
    if (restrictedIds.length > 0 && !licenceDetails.ok) return apiError(400, "validation_error", licenceDetails.message);

    // F-1008: rolling 30-day cap per customer / licence reference (loose lines + bundle constituents), enforced server-side.
    const rolling = await checkRollingLimits(tenantId, customer.id, licenseRaw || null, cart.lines, bundleLines);
    if (rolling.length > 0) {
      return NextResponse.json(
        { error: "quantity_limit_30_days", message: rolling.map(rollingLimitMessage).join(" "), retryable: false, items: rolling },
        { status: 409 }
      );
    }

    // SF2: optional customer tax ID / GST number (printed on the invoice). Invalid input is a field error, never silently dropped.
    const taxRaw = typeof body.customerTaxId === "string" ? normaliseTaxId(body.customerTaxId) : "";
    const taxErr = taxIdError(taxRaw);
    if (taxErr) {
      return NextResponse.json(
        { error: "validation_error", message: "Check the tax ID.", retryable: false, fieldErrors: { customerTaxId: [taxErr] } },
        { status: 400 }
      );
    }
    if (taxRaw) await withTenantContext(tenantId, (tx) => tx.user.updateMany({ where: { id: customer.id, tenantId }, data: { taxId: taxRaw } })).catch(() => undefined); // F-1053 remember for next time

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
      const result = await validateDiscountCode(tenantId, discountCode, checkoutSubtotalWithBundles(cart.subtotal, bundleLines), customer.id, cart.lines);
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
      applicatorLicenceIssuer: restrictedIds.length > 0 && licenceDetails.ok ? licenceDetails.issuer : null,
      applicatorLicenceExpiry: restrictedIds.length > 0 && licenceDetails.ok ? licenceDetails.expiry : null,
      customerTaxId: taxRaw || undefined,
      termsVersion: await currentTermsVersionLabel(),
      discountId,
      groupOrderMembers: sanitizeGroupOrderMembers(body.groupOrderMembers) ?? undefined,
      idempotencyKey,
    });

    // SUCCESS — the only outcome ever cached for replay.
    await cacheCheckoutSuccess(tenantId, customer.id, idempotencyKey, session, bodyHash);
    return NextResponse.json(session, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CheckoutUnavailableError) {
      // Gate failure (store not onboarded / demo live-mode lock): clear message, no Stripe call made.
      return apiError(409, err.reason, err.message, false);
    }
    if (err instanceof CheckoutMinimumError) {
      return NextResponse.json(
        { error: "below_minimum_order", message: err.message, minimum: err.minimum, shortBy: err.shortBy, retryable: false },
        { status: 400 }
      );
    }
    if (err instanceof CheckoutTotalTooLargeError) {
      return apiError(400, "order_total_too_large", err.message, false);
    }
    if (err instanceof CheckoutChargeTooSmallError) {
      return apiError(400, "charge_too_small", err.message, false);
    }
    if (err instanceof CheckoutCurrencyError) {
      return apiError(400, err.code, err.message, false);
    }
    if (err instanceof DiscountHeldError) {
      return NextResponse.json(
        { error: "discount_invalid", valid: false, reason: err.reason, message: DISCOUNT_REASON_MESSAGES[err.reason], retryable: false },
        { status: 400 }
      );
    }
    if (err instanceof CheckoutSessionError) {
      // Already logged with tenant/cart/key/Stripe error in stripe-session.ts.
      if (!err.retryable) {
        // Deterministic Stripe rejection (invalid request / card / permission): retrying can't help.
        return apiError(422, "payment_unavailable", "We couldn't start a payment for this order. Nothing was charged. Please contact the store.", false);
      }
      return apiError(502, "payment_provider_error", "We couldn't start your payment. Nothing was charged — please try again.", true);
    }
    // A-010: this route answers its own errors, so the global NUL mapping (lib/errors.ts) never sees them: a NUL in the discount code or the license
    // reference reaches PostgreSQL (22021 text / 22P05 jsonb) and used to come back as a 500.
    if (isNulByteDbError(err)) return apiError(400, "validation_error", "Text fields cannot contain null characters.", false);
    logErr("[checkout] create-session failed", err);
    return apiError(500, "internal_error", "We couldn't start your payment. Nothing was charged — please try again.", true);
  } finally {
    // Released on EVERY outcome (success, any failure, a crash) so a retry with the same key
    // re-runs the real checks immediately. The cached success (if any) is what dedups from here on.
    if (lock === "acquired") await releaseCheckoutLock(tenantId, customer.id, idempotencyKey);
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

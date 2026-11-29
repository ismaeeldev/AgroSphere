import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { validateDiscountCode, formatMoney } from "@/lib/discounts";
import { apiError } from "@/lib/storefront/customer-api";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { priceCheckoutLines, readCheckoutCart, checkoutSubtotalWithBundles } from "@/lib/checkout/cart";
import { withTenantContext } from "@/lib/auth-db";
import { readCheckoutBundleLines } from "@/lib/bundles/server";
import { checkDiscountValidateRateLimit } from "@/lib/checkout/rate-limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/checkout/validate-discount — Module 7.6, the checkout FORM's "Apply" button.
//
// A read-only PRE-CHECK (Module 6.6's validateDiscountCode) against the customer's CURRENT persisted
// cart subtotal, plus the amount the code would take off (6.6's applyDiscountToLineItems — the one
// pricing function). It NEVER redeems: redemption happens only at payment confirmation (Module 8).
// It is also not trusted later — create-session re-runs validateDiscountCode itself on submit.
//
// POST (not GET) + withCsrfCheck because it reads per-customer redemption history; the response
// for an invalid code is validateDiscountCode's exact reason/message, never a generic "invalid code".

async function handler(req: NextRequest): Promise<NextResponse> {
  const resolved = await resolveCheckoutCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  // Brute-force guard: after auth, before any body parsing or DB work.
  const rl = await checkDiscountValidateRateLimit(tenantId, customer.id);
  if (!rl.allowed) return rateLimitedResponse(rl.retryAfterSeconds) as NextResponse;

  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!code) return apiError(400, "validation_error", "Enter a discount code.");
  if (code.length > 64) {
    return NextResponse.json({ valid: false, reason: "not_found", message: "Code not found" });
  }

  const cart = await readCheckoutCart(tenantId, customer.id);
  // Module 12.3: bundle lines (BundleCartItem) count toward the minimum order value and are priced too.
  const bundleLines = cart ? await withTenantContext(tenantId, (tx) => readCheckoutBundleLines(tx, tenantId, cart.cartId)) : [];
  if (!cart || (cart.lines.length === 0 && bundleLines.length === 0)) return apiError(400, "cart_empty", "Your cart is empty.");

  const result = await validateDiscountCode(tenantId, code, checkoutSubtotalWithBundles(cart.subtotal, bundleLines), customer.id, cart.lines);
  if (!result.valid) {
    return NextResponse.json({ valid: false, reason: result.reason, message: result.message });
  }

  const pricing = priceCheckoutLines(
    result.discount,
    cart.lines,
    bundleLines.map((b) => ({ bundleId: b.bundleId, price: b.price, quantity: b.quantity }))
  );
  if (!pricing.couponApplied && !pricing.volumeSupersededCoupon) {
    // A real, usable code whose scope (specific products/categories) matches nothing in this cart.
    return NextResponse.json({
      valid: false,
      reason: "not_applicable",
      // F-231: say why when the cart holds bundles (a code limited to products or categories never applies to a bundle).
      message: bundleLines.length > 0
        ? "This code doesn't apply to any of the items in your cart. Bundles are not included in codes limited to specific products or categories."
        : "This code doesn't apply to any of the items in your cart",
    });
  }
  if (!pricing.couponApplied) {
    // F-2116: the code is real and in scope, but the volume price is already lower on every line: say so instead of "applied, 0.00 off".
    return NextResponse.json({ valid: false, reason: "superseded_by_volume", message: "Your volume price is already better than this code, so it does not change your total." });
  }
  return NextResponse.json({
    valid: true,
    code: result.discount.code,
    amountOff: pricing.couponDiscountTotal,
    amountOffLabel: formatMoney(pricing.couponDiscountTotal, cart.currency),
    // Module 12.4: per-line winner (display only) - coupon and volume tiers never compound.
    lines: pricing.lines.map((l) => ({ productId: l.productId, isBundle: l.isBundle === true, reduction: l.appliedReduction })),
    total: pricing.finalSubtotal,
    totalLabel: formatMoney(pricing.finalSubtotal, cart.currency),
  });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

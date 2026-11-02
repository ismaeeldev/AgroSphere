import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { validateDiscountCode, formatMoney } from "@/lib/discounts";
import { apiError } from "@/lib/storefront/customer-api";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { priceCheckoutLines, readCheckoutCart } from "@/lib/checkout/cart";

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

  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!code) return apiError(400, "validation_error", "Enter a discount code.");
  if (code.length > 64) {
    return NextResponse.json({ valid: false, reason: "not_found", message: "Code not found" });
  }

  const cart = await readCheckoutCart(tenantId, customer.id);
  if (!cart || cart.lines.length === 0) return apiError(400, "cart_empty", "Your cart is empty.");

  const result = await validateDiscountCode(tenantId, code, cart.subtotal, customer.id);
  if (!result.valid) {
    return NextResponse.json({ valid: false, reason: result.reason, message: result.message });
  }

  const pricing = priceCheckoutLines(result.discount, cart.lines);
  if (!pricing.couponApplied) {
    // A real, usable code whose scope (specific products/categories) matches nothing in this cart.
    return NextResponse.json({
      valid: false,
      reason: "not_applicable",
      message: "This code doesn't apply to any of the items in your cart",
    });
  }
  return NextResponse.json({
    valid: true,
    code: result.discount.code,
    amountOff: pricing.couponDiscountTotal,
    amountOffLabel: formatMoney(pricing.couponDiscountTotal, cart.currency),
    total: pricing.finalSubtotal,
    totalLabel: formatMoney(pricing.finalSubtotal, cart.currency),
  });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);

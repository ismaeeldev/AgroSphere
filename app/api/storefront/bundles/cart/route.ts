import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";
import { addBundleToCart } from "@/lib/bundles/server";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 12.3: add a bundle to the cart. F-2134: guests add bundles like products; the guest cart merges into the account on login (mergeCartOnLogin keeps bundle lines).
async function handler(req: NextRequest) {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx || !ctx.owner) {
    return NextResponse.json({ error: "login_required", message: "Your cart is not available right now. Please try again.", retryable: false }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as { bundleId?: unknown; quantity?: unknown } | null;
  if (!body || typeof body.bundleId !== "string") {
    return NextResponse.json({ error: "validation_error", message: "Invalid request.", retryable: false }, { status: 400 });
  }
  // Only an omitted quantity defaults to 1; a wrong type ("5", null, true) is a validation error, never a silent 1.
  if (body.quantity !== undefined && typeof body.quantity !== "number") {
    return NextResponse.json({ error: "invalid_quantity", message: "Choose a whole-number quantity.", retryable: false }, { status: 400 });
  }
  const qty = body.quantity ?? 1;
  const r = await addBundleToCart(ctx.tenantId, ctx.owner, body.bundleId, qty);
  if (!r.ok) return NextResponse.json({ error: r.reason, message: r.message, retryable: false }, { status: r.reason === "not_available" ? 404 : r.reason === "invalid_quantity" ? 400 : 409 });
  return NextResponse.json({ ok: true, quantity: r.quantity, capped: r.capped, ...(r.capped ? { message: `Maximum per order reached: the line holds ${r.quantity}.` } : {}) });
}
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

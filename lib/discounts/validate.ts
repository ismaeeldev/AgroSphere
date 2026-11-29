import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { requirePlan } from "@/lib/guards/require-plan";
import { eligibleSubtotal } from "./apply";
import { customerEmailKey } from "./email-key";
import {
  DISCOUNT_REASON_MESSAGES,
  belowMinimumMessage,
  normalizeDiscountCode,
  type DiscountScopeValue,
  type DiscountTypeValue,
  type DiscountValidationReason,
} from "./shared";

// ============================================================================================
// Module 6.6 (SRS 3.5.4) — checkout-time coupon PRE-CHECK.
//
// Built and exported here; CALLED by a later module's checkout flow (Module 7.6 / Module 8). That
// module must import this function rather than re-deriving any validation logic.
//
// PRE-CHECK ONLY: this reads the current counters, it reserves nothing. It can legitimately return
// `valid: true` a moment before a concurrent checkout consumes the last global redemption — that is
// expected. The REAL enforcement is redeemDiscountCode (lib/discounts/redemption.ts), whose atomic
// conditional UPDATE runs inside the checkout's own transaction; when it returns
// `{ success: false }` the checkout must show the usage-limit message and must NOT charge/fulfil as
// if the discount had applied.
//
// ---- STACKING RULE WITH VOLUME PRICING (SRS 3.5.4 / 3.14.10 — read before wiring Module 12.4) ----
// A discount code and a volume-pricing price break are MUTUALLY EXCLUSIVE on the same line item:
// whichever gives the farmer the LOWER line price applies, and they NEVER compound (the coupon is
// never applied on top of an already-volume-discounted price, nor vice versa). This function does
// not price anything — it only answers "may this code be used on this cart at all?". The per-line
// pricing, including the exclusivity rule, lives in ONE place: applyDiscountToLineItems
// (lib/discounts/apply.ts), which already accepts an optional per-line `volumeUnitPrice` and picks
// the better of the two per line. Module 12.4's resolveLineItemPrice should compute each line's
// volume-break price and pass it in as `volumeUnitPrice` — NOT pre-reduce `unitPrice` with the
// volume price before calling it (that would compound the two). Nothing here precludes that: the
// minimum-order check below compares against the cart subtotal the CALLER passes in. Per the 12.4 spec
// that is the PRE-DISCOUNT subtotal at the ALREADY VOLUME-RESOLVED unit prices (never a hypothetical
// list-price subtotal): lib/checkout/cart.ts `subtotal` / checkoutSubtotalWithBundles do exactly that.
// ============================================================================================

export interface ValidatedDiscount {
  id: string;
  code: string;
  type: DiscountTypeValue;
  value: number;
  scope: DiscountScopeValue;
  scopeIds: string[];
  minimumOrderValue: number | null;
}

export type DiscountValidationResult =
  | { valid: true; discount: ValidatedDiscount; reason?: undefined; message?: undefined }
  | { valid: false; reason: DiscountValidationReason; message: string; discount?: undefined };

interface DiscountLookupRow {
  id: string;
  code: string;
  type: DiscountTypeValue;
  value: Prisma.Decimal;
  usageLimitGlobal: number | null;
  usageLimitPerCustomer: number | null;
  minimumOrderValue: Prisma.Decimal | null;
  scope: DiscountScopeValue;
  scopeIds: string[] | null;
  startDate: Date | null;
  expiryDate: Date | null;
  isActive: boolean;
  redemptionsUsed: number;
  currency: string;
}

function fail(reason: Exclude<DiscountValidationReason, "below_minimum_order">): DiscountValidationResult {
  return { valid: false, reason, message: DISCOUNT_REASON_MESSAGES[reason] };
}

/**
 * Checks, IN THIS EXACT ORDER, returning the FIRST failure with its own specific reason/message:
 *   1. the code exists for this tenant (case-insensitive)      -> not_found
 *   2. isActive                                                 -> inactive
 *   3. not past expiryDate                                      -> expired
 *   4. not before startDate                                     -> not_started
 *   5. redemptionsUsed < usageLimitGlobal (if set)              -> usage_limit_reached
 *   6. this customer's DiscountRedemption count < per-customer  -> customer_limit_reached
 *   7. cartSubtotal >= minimumOrderValue (if set)               -> below_minimum_order
 *
 * Case-insensitive lookup uses `lower("code") = lower($input)` — the IDENTICAL expression the
 * discount_tenant_code_lower_idx unique index is built on, so the lookup and the uniqueness
 * guarantee share one collation (the database default) and can never disagree, including for
 * non-ASCII codes. (Prisma's `mode: "insensitive"` compiles to ILIKE, a different comparison —
 * deliberately not used here.)
 *
 * Refund/cancellation note: step 6 counts DiscountRedemption rows regardless of what happened to
 * the order afterwards — a refunded/cancelled order's redemption still counts (SRS 3.5.4).
 */
export async function validateDiscountCode(
  tenantId: string,
  code: string,
  cartSubtotal: number,
  customerId: string,
  /** F-2114: when given, a product- or category-scoped code checks its minimum against the in-scope lines only (store-wide codes keep the whole cart). */
  scopeLines?: { productId: string; categoryId: string; price: number; quantity: number; volumeUnitPrice?: number | null }[]
): Promise<DiscountValidationResult> {
  const normalized = normalizeDiscountCode(code);
  if (!normalized) return fail("not_found");

  // A-008: Discounts & Coupons is a Standard+ module. After a downgrade the codes stay in the table (data is kept, never deleted) but must
  // stop applying at checkout, exactly like leftover volume tiers and bundles do ("leftover data after a downgrade never applies").
  // Same gate as the dashboard routes: the editable Feature Gating Matrix first, plan rank as the fallback.
  if (!(await requirePlan(tenantId, "standard", "discounts"))) return fail("inactive");

  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<DiscountLookupRow[]>`
      SELECT d.id, d.code, d.type::text AS type, d.value, d."usageLimitGlobal", d."usageLimitPerCustomer",
             d."minimumOrderValue", d.scope::text AS scope, d."scopeIds", d."startDate", d."expiryDate",
             d."isActive", d."redemptionsUsed", t."defaultCurrency" AS currency
      FROM "Discount" d
      JOIN "Tenant" t ON t.id = d."tenantId"
      WHERE d."tenantId" = ${tenantId} AND lower(d.code) = lower(${normalized})
      LIMIT 1
    `;
    const d = rows[0];
    if (!d) return fail("not_found");
    if (!d.isActive) return fail("inactive");

    const now = Date.now();
    if (d.expiryDate && d.expiryDate.getTime() <= now) return fail("expired");
    if (d.startDate && d.startDate.getTime() > now) return fail("not_started");

    if (d.usageLimitGlobal !== null && d.redemptionsUsed >= d.usageLimitGlobal) return fail("usage_limit_reached");

    if (d.usageLimitPerCustomer !== null) {
      // F-2117: the same mailbox under another account counts as the same customer.
      const emailKey = customerEmailKey((await tx.user.findUnique({ where: { id: customerId }, select: { email: true } }))?.email);
      const used = await tx.discountRedemption.count({ where: { discountId: d.id, OR: [{ customerId }, ...(emailKey ? [{ emailKey }] : [])] } });
      if (used >= d.usageLimitPerCustomer) return fail("customer_limit_reached");
    }

    const minimum = d.minimumOrderValue === null ? null : Number(d.minimumOrderValue);
    const basis = scopeLines && d.scope !== "store_wide" ? eligibleSubtotal({ scope: d.scope, scopeIds: d.scopeIds ?? [] }, scopeLines) : cartSubtotal;
    if (minimum !== null && basis < minimum) {
      return { valid: false, reason: "below_minimum_order", message: belowMinimumMessage(minimum, d.currency) };
    }

    return {
      valid: true,
      discount: {
        id: d.id,
        code: d.code,
        type: d.type,
        value: Number(d.value),
        scope: d.scope,
        scopeIds: d.scopeIds ?? [],
        minimumOrderValue: minimum,
      },
    };
  });
}

import type { Prisma } from "@prisma/client";
import { customerEmailKey } from "./email-key";

// ============================================================================================
// Module 6.6 (SRS 3.5.4) — the ATOMIC, race-safe discount redemption.
//
// `tx` is REQUIRED — deliberately NOT optional, and there is NO internal fallback that opens a
// transaction. This function is only ever one step of a larger, CALLER-OWNED checkout transaction
// (Module 7/8), and it must commit or roll back together with that transaction's other steps.
// Same injected-tx contract as 6.4's decrementStock/restoreStock (lib/stock.ts); unlike 6.5's
// transitionOrderStatus (where tx is optional), there is no legitimate standalone caller here, so
// omitting `tx` is a TypeScript compile error rather than a silent self-opened transaction.
//
// The caller's tx must already carry `app.tenant_id` (open it via withTenantContext) — Discount
// and DiscountRedemption are RLS-protected, and a tx without tenant context sees zero rows (the
// UPDATE below would then simply report `{ success: false }`).
//
// ---- CHECKOUT COMPOSABILITY CONTRACT (cross-reference: 6.5 state-machine.ts) ----------------
// Module 7/8's checkout must run redemption, stock decrement and the payment_confirmed write in
// ONE transaction:
//
//   await withTenantContext(tenantId, async (tx) => {
//     const redeemed = await redeemDiscountCode(discountId, customerId, orderId, tx);
//     if (!redeemed.success) throw new DiscountNoLongerAvailableError(redeemed.reason); // rolls back
//     await transitionOrderStatus(orderId, "payment_confirmed", context, tx); // decrementStock inside
//   });
//
// On `{ success: false }` the caller must treat the code as having JUST become invalid (show the
// usage-limit-reached message, re-price without it) — never proceed to charge/fulfil as if the
// discount applied.
//
// ---- PERMANENCE ------------------------------------------------------------------------------
// This is the ONLY code in the project that writes Discount.redemptionsUsed or DiscountRedemption.
// It is NOT called (in reverse, or at all) on cancellation/refund: a code is consumed at the moment
// of successful checkout, permanently. No cancellation/refund path may delete DiscountRedemption
// rows or decrement redemptionsUsed (closes the redemption-cycling fraud vector).
// ============================================================================================

export type RedeemFailureReason = "usage_limit_reached" | "customer_limit_reached";

export interface RedeemDiscountResult {
  success: boolean;
  /** Present only when success is false. */
  reason?: RedeemFailureReason;
}

export async function redeemDiscountCode(
  discountId: string,
  customerId: string,
  orderId: string,
  tx: Prisma.TransactionClient
): Promise<RedeemDiscountResult> {
  // SAVEPOINT so the per-customer re-check below can undo THIS function's own increment without
  // aborting the caller's surrounding transaction (same technique as 6.5's order_stock_decrement).
  await tx.$executeRaw`SAVEPOINT redeem_discount`;

  // (1) The race-closing step: ONE conditional UPDATE, never a read-then-write. Mirrors
  // decrementStock's `WHERE stock >= qty` exactly. Two concurrent checkouts racing for the last
  // global slot: the second UPDATE blocks on the first's row lock, and once the first commits
  // Postgres re-evaluates the WHERE clause against the NEW row version — so exactly one of them
  // matches. `usageLimitGlobal IS NULL OR ...` is load-bearing: `NULL < n` is NULL (falsy) in SQL,
  // so without the IS NULL branch an unlimited code could never be redeemed at all.
  const affected = await tx.$executeRaw`
    UPDATE "Discount"
    SET "redemptionsUsed" = "redemptionsUsed" + 1
    WHERE id = ${discountId} AND ("usageLimitGlobal" IS NULL OR "redemptionsUsed" < "usageLimitGlobal")
  `;
  if (affected !== 1) {
    await tx.$executeRaw`RELEASE SAVEPOINT redeem_discount`;
    return { success: false, reason: "usage_limit_reached" };
  }

  // (2) Per-customer limit, re-checked AFTER the UPDATE: this transaction now holds the Discount
  // row lock until it commits, so concurrent redemptions of this code are serialized from here on,
  // and this fresh statement (READ COMMITTED => new snapshot) sees every previously-committed
  // redemption row — including one a concurrent checkout by the SAME customer committed while we
  // were blocked. validateDiscountCode's per-customer pre-check alone could not close that race.
  const limitRows = await tx.$queryRaw<{ usageLimitPerCustomer: number | null }[]>`
    SELECT "usageLimitPerCustomer" FROM "Discount" WHERE id = ${discountId}
  `;
  const perCustomerLimit = limitRows[0]?.usageLimitPerCustomer ?? null;
  // F-2117: the same mailbox under another account counts as the same customer.
  const emailKey = customerEmailKey((await tx.user.findUnique({ where: { id: customerId }, select: { email: true } }))?.email);
  if (perCustomerLimit !== null) {
    const used = await tx.discountRedemption.count({ where: { discountId, OR: [{ customerId }, ...(emailKey ? [{ emailKey }] : [])] } });
    if (used >= perCustomerLimit) {
      // Undo only our own uncommitted increment — this is not a "reversal" of a consumed
      // redemption (nothing was ever consumed); the savepoint restores the row byte-for-byte.
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT redeem_discount`;
      await tx.$executeRaw`RELEASE SAVEPOINT redeem_discount`;
      return { success: false, reason: "customer_limit_reached" };
    }
  }

  // (3) Only after the conditional update succeeded: the permanent redemption record, same tx.
  await tx.discountRedemption.create({ data: { discountId, customerId, orderId, emailKey } });
  await tx.$executeRaw`RELEASE SAVEPOINT redeem_discount`;
  return { success: true };
}

/**
 * Module 8.2 hardening (abandoned-order hold release). An UNPAID order (never confirmed: no
 * PaymentIntent, no stock taken, status pending/cancelled) that is being abandoned must not keep a
 * consumed use. Normally the hold is just the pending Order row (not a redemption) and cancelling
 * it frees the use; this also returns any stray redemption row (e.g. a free-order confirmation that
 * was rolled back after redeeming). Never touches a paid / fulfilled order (permanence rule).
 * Idempotent and concurrency-safe: one DELETE ... RETURNING row-locks, a second call finds nothing.
 */
export async function releaseUnpaidOrderRedemption(orderId: string, tx: Prisma.TransactionClient): Promise<{ released: boolean }> {
  const rows = await tx.$queryRaw<{ discountId: string }[]>`
    DELETE FROM "DiscountRedemption" dr USING "Order" o
    WHERE dr."orderId" = ${orderId} AND o.id = dr."orderId"
      AND o."stockDecrementedAt" IS NULL AND o."stripePaymentIntentId" IS NULL
      AND o.status::text IN ('pending', 'cancelled')
    RETURNING dr."discountId"
  `;
  for (const row of rows) {
    await tx.$executeRaw`
      UPDATE "Discount" SET "redemptionsUsed" = GREATEST("redemptionsUsed" - 1, 0) WHERE id = ${row.discountId}
    `;
  }
  return { released: rows.length > 0 };
}

/**
 * Module 8.4 (B3): returns a redemption to the pool for an order that NEVER shipped through no fault
 * of the customer - today only an oversold order (payment taken, stock short) that staff then
 * cancel/refund. Ordinary cancel/refund of a fulfilled-or-fulfillable order does NOT call this
 * (the permanence rule above still stands: no redemption cycling). Idempotent: a second call finds no
 * row and does nothing. Runs on the caller's tx (tenant context required, same as redeemDiscountCode).
 */
export async function releaseDiscountRedemption(
  orderId: string,
  tx: Prisma.TransactionClient
): Promise<{ released: boolean }> {
  const rows = await tx.$queryRaw<{ discountId: string }[]>`
    DELETE FROM "DiscountRedemption" WHERE "orderId" = ${orderId} RETURNING "discountId"
  `;
  for (const row of rows) {
    await tx.$executeRaw`
      UPDATE "Discount" SET "redemptionsUsed" = GREATEST("redemptionsUsed" - 1, 0) WHERE id = ${row.discountId}
    `;
  }
  return { released: rows.length > 0 };
}

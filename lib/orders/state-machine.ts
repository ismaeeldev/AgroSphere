import type { Prisma, OrderStatus } from "@prisma/client";
import { withTenantContext, resolveUserTenantId } from "@/lib/auth-db";
import { decrementStock, restoreStock } from "@/lib/stock";
import { lockProductStocks, reconcileLowStockCrossings, runBookkeepingIsolated } from "./low-stock-crossing";
import { releaseDiscountRedemption } from "@/lib/discounts/redemption";
import { getStripe } from "@/lib/stripe/client";
import { detectZeroToPositive, signalRestocked } from "@/lib/stock-watch/crossing";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { issueRefund } from "@/lib/payments/issue-refund";
import { expireOpenCheckoutSession } from "./expire-session";
import { isAllowedTransition, type TransitionInitiator } from "./transitions";
import { enqueueOrderStatusNotification, enqueueStaffOrderAlert } from "./notifications";

// ============================================================================================
// Module 6.5 (SRS 3.5.1 / 3.5.1a / 3.5.1b) — THE Order state machine.
//
// HARD RULE: this file is the ONLY place in the codebase that writes `Order.status` (or
// `cancelledBy` / `stockDecrementedAt` / `stockRestoredAt`). Every status change — staff action,
// Stripe webhook (Module 8), customer self-cancellation (Storefront /profile, Module 7), oversold
// resolution — goes through one of the exported functions below:
//   - transitionOrderStatus        (the single authoritative gate, every caller)
//   - attemptCustomerCancellation  (SRS 3.5.1b's 3-phase farmer cancellation)
//   - refundAndCancelOversoldOrder (the oversold "Refund & Cancel" resolution: gate + refund)
//   - cancelOversoldOrderWithoutRefund (oversold "Cancel — No Refund Needed": gate only, for an
//     order with no Stripe PaymentIntent, e.g. paid off-platform)
// The only other status write is the PRIVATE revertStatusAfterFailedRefund helper, used solely
// by the two refund-bearing functions above to undo their own Phase 1 when Stripe fails.
// Order CREATION (lib/orders/manual-order.ts, later Module 7 checkout) inserts a row and relies
// on the column default `pending` — it never sets status itself.
// ============================================================================================

export interface TransitionContext {
  actorUserId?: string;
  actorNameSnapshot?: string;
  cancelledBy?: "customer" | "staff";
  /**
   * Which column(s) of SRS 3.5.1a's table this caller may use. "staff" = the staff-initiated
   * column only, "system" = the system/webhook column, "oversold_resolution" = only the
   * payment_confirmed_oversold resolution targets, omitted = any of them (the spec's "this one
   * function serves both callers"). The generic staff status-action route always passes "staff";
   * Module 8's webhook handler should pass "system".
   */
  initiator?: TransitionInitiator;
  /**
   * REQUIRED when `tx` is omitted: the internally-opened transaction must set `app.tenant_id`
   * (Postgres RLS) before it can even see the order. When `tx` is injected, the caller's
   * transaction must already carry tenant context (e.g. it was opened via withTenantContext); if
   * provided alongside `tx`, it is additionally cross-checked against the order's own tenantId.
   */
  tenantId?: string;
}

export interface TransitionResult {
  success: boolean;
  error?: string;
  message?: string;
  /** The order's status after the call (may differ from the requested one — see oversold). */
  status?: OrderStatus;
  /** false for an idempotent same-status no-op — callers must not notify on a no-op. */
  changed?: boolean;
}

interface LockedOrderRow {
  id: string;
  tenantId: string;
  customerId: string;
  status: OrderStatus;
  cancelledBy: "customer" | "staff" | null;
  stockDecrementedAt: Date | null;
  stockRestoredAt: Date | null;
  stripePaymentIntentId: string | null;
  total: string | number;
  refundedAmount: string | number;
}

/**
 * Reads the order AND takes a row lock (SELECT ... FOR UPDATE) for the rest of the caller's
 * transaction. This is what makes every read-check-write below race-safe: a concurrent
 * transitionOrderStatus or attemptCustomerCancellation against the same order blocks until this
 * transaction commits, then re-evaluates against the committed status.
 */
async function lockOrder(tx: Prisma.TransactionClient, orderId: string): Promise<LockedOrderRow | null> {
  const rows = await tx.$queryRaw<LockedOrderRow[]>`
    SELECT id, "tenantId", "customerId", status::text AS status, "cancelledBy"::text AS "cancelledBy",
           "stockDecrementedAt", "stockRestoredAt", "stripePaymentIntentId",
           total::text AS total, "refundedAmount"::text AS "refundedAmount"
    FROM "Order"
    WHERE id = ${orderId}
    FOR UPDATE
  `;
  return rows[0] ?? null;
}

/**
 * Conditional status write — only applies if the order is STILL at `from` (belt-and-braces on
 * top of the row lock). Throws if it matched nothing, which aborts the surrounding transaction so
 * any stock work done earlier in it rolls back with it.
 */
async function writeStatus(
  tx: Prisma.TransactionClient,
  orderId: string,
  from: OrderStatus,
  to: OrderStatus,
  extra: Prisma.OrderUpdateManyMutationInput = {}
): Promise<void> {
  const result = await tx.order.updateMany({
    where: { id: orderId, status: from },
    data: { ...extra, status: to, ...(to === "delivered" ? { deliveredAt: new Date() } : {}) },
  });
  if (result.count !== 1) {
    throw new Error(`Order ${orderId} status write ${from} -> ${to} matched ${result.count} rows (concurrent change?)`);
  }
}

/**
 * Restores every line item's stock for an order, AT MOST ONCE per order, and only if this order's
 * stock was actually decremented (stockDecrementedAt set by the pending -> payment_confirmed
 * transition). The claim is a single conditional UPDATE (`WHERE "stockRestoredAt" IS NULL AND
 * "stockDecrementedAt" IS NOT NULL`), so two concurrent/retried callers can never both restore —
 * the caller-side idempotency guard restoreStock itself does not have. Restores each OrderItem's
 * exact `quantity`, i.e. exactly what decrementStock took. Must run inside the caller's tx.
 */
async function restoreOrderStockOnce(tx: Prisma.TransactionClient, orderId: string, tenantId: string): Promise<{ restored: boolean }> {
  const claimed = await tx.order.updateMany({
    where: { id: orderId, stockRestoredAt: null, stockDecrementedAt: { not: null } },
    data: { stockRestoredAt: new Date() },
  });
  if (claimed.count === 0) return { restored: false };
  const items = await tx.orderItem.findMany({
    where: { orderId },
    select: { productId: true, quantity: true },
    orderBy: { productId: "asc" },
  });
  // Module 12.5: capture pre-restore stock under the row lock (caller-level, not inside restoreStock).
  // Module 8.4 (B2): the lock-for-detection and both bookkeeping hooks are isolated in savepoints - a
  // failure there must never block the restore itself (or the cancellation/refund it belongs to).
  const productIds = items.map((i) => i.productId);
  const watchBefore = await runBookkeepingIsolated(tx, "lock stock before restore", () => lockProductStocks(tx, tenantId, productIds), new Map<string, number>());
  for (const item of items) {
    await restoreStock(tx, item.productId, item.quantity, { orderId });
  }
  const crossed = await runBookkeepingIsolated(tx, "detect back-in-stock", () => detectZeroToPositive(tx, tenantId, watchBefore, productIds), [] as string[]);
  await signalRestocked(tenantId, crossed); // fire-and-forget (never throws); also covers bundle constituents (OrderItem rows)
  // Module 12.2: caller-level hook (NOT inside restoreStock) - stock went UP, so close any open low-stock event.
  await runBookkeepingIsolated(tx, "resolve low-stock events", () => reconcileLowStockCrossings(tx, tenantId, productIds, { source: "order_restored", resolveOnly: true }), null);
  return { restored: true };
}

async function writeOrderAudit(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: string;
    orderId: string;
    action: string;
    actorUserId?: string | null;
    actorNameSnapshot: string;
    metadata: Prisma.InputJsonValue;
  }
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorUserId: params.actorUserId ?? null,
      actorNameSnapshot: params.actorNameSnapshot,
      tenantId: params.tenantId,
      action: params.action,
      targetType: "Order",
      targetId: params.orderId,
      metadata: params.metadata,
    },
  });
}

async function runTransition(
  tx: Prisma.TransactionClient,
  orderId: string,
  toStatus: OrderStatus,
  context: TransitionContext,
  internal: { refundIssuedByCaller?: boolean; disputeWonRestore?: boolean } = {}
): Promise<TransitionResult & { tenantId?: string }> {
  const order = await lockOrder(tx, orderId);
  // RLS makes another tenant's order invisible — "not found" is the correct, non-leaking answer.
  if (!order || (context.tenantId && order.tenantId !== context.tenantId)) {
    return { success: false, error: "not_found", message: "Order not found." };
  }
  const from = order.status;

  // (1) Idempotency FIRST, as its own explicit branch, BEFORE any table lookup. A same-status
  // request is not a row in the transition table — a table-first implementation would wrongly
  // reject it as an invalid jump (Testing item 9). No write, no audit row, no notification.
  if (toStatus === from) {
    return { success: true, status: from, changed: false, tenantId: order.tenantId };
  }
  // A repeated confirmation attempt (e.g. a re-delivered payment webhook) for an order whose
  // confirmation already resolved to oversold is the same no-op: the attempt already happened.
  // A-011: only for the system caller that re-delivers a confirmation. A STAFF request for oversold -> payment_confirmed is an illegal jump (SRS 3.5.1a)
  // and must be rejected like every other one, not acknowledged with a 200 that reports the unchanged "oversold" status.
  if (toStatus === "payment_confirmed" && from === "payment_confirmed_oversold" && context.initiator !== "staff") {
    return { success: true, status: from, changed: false, tenantId: order.tenantId };
  }

  // (2) The transition table — the API-layer enforcement SRS 3.5.1a requires.
  // payment_confirmed_oversold is never a directly-requestable target: it is only ever entered
  // by THIS function, instead of payment_confirmed, when the stock check fails.
  if (toStatus === "payment_confirmed_oversold" || !isAllowedTransition(from, toStatus, context.initiator)) {
    return {
      success: false,
      error: "invalid_transition",
      message: `An order can't move from "${from}" to "${toStatus}".`,
      status: from,
    };
  }
  // disputed -> <pre-dispute status> exists only for a won/closed dispute (restoreOrderAfterDisputeWon).
  if (from === "disputed" && !internal.disputeWonRestore) {
    return {
      success: false,
      error: "invalid_transition",
      message: `An order can't move from "${from}" to "${toStatus}".`,
      status: from,
    };
  }
  // -> refunded (today reachable ONLY as the oversold "Refund & Cancel" resolution) records that
  // the customer's money went back. Only refundAndCancelOversoldOrder — which issues the Stripe
  // refund right after this claim and reverts on failure — may request it; the public
  // transitionOrderStatus can never mark an order refunded without a refund actually being issued.
  if (toStatus === "refunded" && !internal.refundIssuedByCaller) {
    return {
      success: false,
      error: "invalid_transition",
      message: "Refunds go through the refund flow (Refund & Cancel), not a plain status change.",
      status: from,
    };
  }
  // payment_confirmed_oversold -> cancelled is the NO-REFUND close-out, legal only when there is
  // no Stripe payment to refund (e.g. a manual order paid off-platform). An oversold order WITH a
  // PaymentIntent must go through refundAndCancelOversoldOrder (-> refunded) so the customer's
  // Stripe payment is actually returned — enforced here at the gate, not just hidden in the UI.
  if (from === "payment_confirmed_oversold" && toStatus === "cancelled" && order.stripePaymentIntentId) {
    return {
      success: false,
      error: "has_stripe_payment",
      message: "This order has a Stripe payment — use Refund & Cancel so the customer is refunded.",
      status: from,
    };
  }

  // Staff cancel of a Stripe-paid order would strand the customer's money (cancelled is not a
  // refundable status). Refuse until the payment is refunded; pending/off-platform orders pass.
  if (
    toStatus === "cancelled" &&
    from !== "pending" &&
    from !== "payment_confirmed_oversold" &&
    order.stripePaymentIntentId &&
    Number(order.refundedAmount) < Number(order.total)
  ) {
    return {
      success: false,
      error: "refund_required",
      message: "This order was paid through Stripe — refund the payment first (Issue Refund), then cancel the order.",
      status: from,
    };
  }

  let finalStatus: OrderStatus = toStatus;

  if (from === "pending" && toStatus === "payment_confirmed") {
    // Stock decrements at payment_confirmed (SRS 3.3.1a), via 6.4's decrementStock on THIS SAME
    // tx. All-or-nothing across line items: a SAVEPOINT brackets the decrements so that if any
    // one line item is short, every decrement already applied to the OTHER line items is rolled
    // back (stock and stockVersion byte-identical to before), and the order goes straight to
    // payment_confirmed_oversold in the same transaction — it is never observably
    // payment_confirmed, not even momentarily. Items are processed in productId order so two
    // concurrent confirmations sharing products always lock Product rows in the same order.
    const items = await tx.orderItem.findMany({
      where: { orderId },
      select: { productId: true, quantity: true },
      orderBy: { productId: "asc" },
    });
    // Module 12.2: lock + read pre-decrement stock (productId order, same as the decrements) so a
    // threshold crossing can be detected as previous > threshold >= new, serialised per product.
    const stockBefore = await runBookkeepingIsolated(tx, "lock stock before decrement", () => lockProductStocks(tx, order.tenantId, items.map((i) => i.productId)), new Map<string, number>());
    await tx.$executeRaw`SAVEPOINT order_stock_decrement`;
    let allDecremented = items.length > 0;
    for (const item of items) {
      const { success } = await decrementStock(tx, item.productId, item.quantity, { orderId: order.id });
      if (!success) {
        allDecremented = false;
        break;
      }
    }
    if (allDecremented) {
      await tx.$executeRaw`RELEASE SAVEPOINT order_stock_decrement`;
      await writeStatus(tx, orderId, from, "payment_confirmed", { stockDecrementedAt: new Date() });
      finalStatus = "payment_confirmed";
      // Module 12.2 (caller-level wrapper, NOT inside decrementStock): record threshold crossings.
      // Module 8.4 (B2): isolated - a bookkeeping failure must never roll back a paid confirmation.
      await runBookkeepingIsolated(tx, "record low-stock crossings", () => reconcileLowStockCrossings(tx, order.tenantId, items.map((i) => i.productId), {
        source: "order_confirmed",
        previousStock: stockBefore,
      }), null);
    } else {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT order_stock_decrement`;
      await tx.$executeRaw`RELEASE SAVEPOINT order_stock_decrement`;
      await writeStatus(tx, orderId, from, "payment_confirmed_oversold");
      finalStatus = "payment_confirmed_oversold";
    }
  } else if (toStatus === "cancelled") {
    // Staff/manual cancellation (pre-shipment only — enforced by the table: shipped/delivered
    // have no cancelled edge). No refund side effect at this module's scope (6.5 spec); stock is
    // restored once, only if it had actually been decremented.
    await writeStatus(tx, orderId, from, "cancelled", { cancelledBy: context.cancelledBy ?? "staff" });
    await restoreOrderStockOnce(tx, orderId, order.tenantId);
  } else if (toStatus === "refunded") {
    await writeStatus(tx, orderId, from, "refunded");
    // Goods that already shipped are not coming back to the shelf: restore stock only for a
    // full refund of a pre-ship order.
    if (from === "payment_confirmed" || from === "processing") {
      await restoreOrderStockOnce(tx, orderId, order.tenantId);
    }
  } else {
    await writeStatus(tx, orderId, from, toStatus);
  }

  // Module 8.4 (B3): an oversold order was paid but never fulfillable; closing it (cancel / refund)
  // returns the discount redemption the payment handler consumed before the stock check.
  let discountReleased = false;
  if (from === "payment_confirmed_oversold" && (finalStatus === "cancelled" || finalStatus === "refunded")) {
    discountReleased = await runBookkeepingIsolated(tx, "release discount redemption", async () => (await releaseDiscountRedemption(orderId, tx)).released, false);
  }

  await writeOrderAudit(tx, {
    tenantId: order.tenantId,
    orderId,
    action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
    actorUserId: context.actorUserId,
    actorNameSnapshot: context.actorNameSnapshot ?? (context.initiator === "system" ? "system" : "staff"),
    metadata: { from, to: finalStatus, requested: toStatus, ...(discountReleased ? { discountReleased: true } : {}) },
  });

  return { success: true, status: finalStatus, changed: true, tenantId: order.tenantId };
}

/**
 * The single authoritative gate for every Order status change (SRS 3.5.1a), staff- OR
 * system-initiated.
 *
 * Optional injected `tx` (4th param), mirroring 6.4's decrementStock/restoreStock exactly:
 *   - `tx` provided  -> runs entirely on the caller's transaction, opens NOTHING itself. The
 *                       caller's tx must already have `app.tenant_id` set (withTenantContext).
 *                       Customer notification is NOT sent (the outer tx hasn't committed yet) —
 *                       the caller must call enqueueOrderStatusNotification after ITS commit when
 *                       the result has `changed: true`.
 *   - `tx` omitted   -> opens its own `prisma.$transaction` (via withTenantContext, so RLS sees
 *                       `context.tenantId`), and enqueues the customer notification after commit.
 *
 * CORRECT FUTURE USAGE (Module 7/8 checkout — read this before writing that flow): the checkout
 * must open ONE outer transaction and pass that same `tx` into BOTH 6.6's
 * `redeemDiscountCode(discountId, customerId, orderId, tx)` (lib/discounts/redemption.ts — `tx`
 * REQUIRED there) AND `transitionOrderStatus(orderId, "payment_confirmed", context, tx)`. Calling transitionOrderStatus WITHOUT `tx` there would run it in a second, independent
 * transaction: if it failed after the discount redemption had already committed, the code would
 * be permanently consumed with no compensating order — the same lost-atomicity bug class 6.4's
 * decrementStock signature exists to prevent, one level higher. Module 8's webhook handler
 * should likewise run its StripeWebhookEvent idempotency write and this call on one `tx`.
 *
 * pending -> payment_confirmed calls decrementStock(tx, ...) per line item on the SAME tx and
 * lands on payment_confirmed_oversold instead if any item is short (all decrements rolled back).
 * -> cancelled / -> refunded call restoreStock(tx, ...) per line item on the SAME tx, at most once
 * per order (stockRestoredAt guard), and only if stock had actually been decremented.
 */
export async function transitionOrderStatus(
  orderId: string,
  toStatus: OrderStatus,
  context: TransitionContext = {},
  tx?: Prisma.TransactionClient
): Promise<TransitionResult> {
  if (tx) {
    const { tenantId: _tenantId, ...result } = await runTransition(tx, orderId, toStatus, context);
    void _tenantId;
    return result;
  }
  if (!context.tenantId) {
    throw new Error("transitionOrderStatus: context.tenantId is required when no transaction client is injected");
  }
  const { tenantId, ...result } = await withTenantContext(context.tenantId, (innerTx) =>
    runTransition(innerTx, orderId, toStatus, context)
  );
  // Strictly AFTER commit, and never for a no-op (dedup layer 1 — see notifications.ts).
  if (result.success && result.changed && result.status && tenantId) {
    await enqueueOrderStatusNotification({ orderId, tenantId, status: result.status });
  }
  return result;
}

/**
 * Module 8.5 — the FULL-refund outcome of the charge.refunded webhook. The only caller allowed to
 * request `-> refunded` outside the oversold resolution: it passes the gate's internal
 * refundIssuedByCaller flag (a refund really happened, Stripe said so). Runs on the caller's tx
 * (withTenantContext); the customer notification is the caller's job.
 */
export async function markOrderRefundedFromWebhook(
  tx: Prisma.TransactionClient,
  orderId: string,
  tenantId: string
): Promise<TransitionResult> {
  const { tenantId: _t, ...result } = await runTransition(
    tx,
    orderId,
    "refunded",
    { initiator: "system", tenantId, actorNameSnapshot: "system" },
    { refundIssuedByCaller: true }
  );
  void _t;
  return result;
}

/**
 * A dispute closed in the merchant's favour: put the order back to the status it had before the
 * dispute opened (recorded in the ORDER_DISPUTE_OPENED audit metadata as `preDisputeStatus`) so
 * staff can resume fulfilment. Runs on the caller's tx; only legal from `disputed`.
 */
export async function restoreOrderAfterDisputeWon(
  tx: Prisma.TransactionClient,
  orderId: string,
  tenantId: string,
  restoreTo: OrderStatus
): Promise<TransitionResult> {
  const { tenantId: _t, ...result } = await runTransition(
    tx,
    orderId,
    restoreTo,
    { initiator: "system", tenantId, actorNameSnapshot: "stripe" },
    { disputeWonRestore: true }
  );
  void _t;
  return result;
}

/** Private: undo a refund-bearing function's own Phase 1 when the Stripe refund fails. */
async function revertStatusAfterFailedRefund(
  tx: Prisma.TransactionClient,
  orderId: string,
  current: OrderStatus,
  revertTo: OrderStatus,
  extra: Prisma.OrderUpdateManyMutationInput = {}
): Promise<boolean> {
  const result = await tx.order.updateMany({
    where: { id: orderId, status: current },
    data: { ...extra, status: revertTo },
  });
  return result.count === 1;
}

export const ALREADY_PROCESSING_MESSAGE =
  "This order has already begun processing — contact support to request cancellation.";
export const REFUND_FAILED_MESSAGE =
  "Your cancellation couldn't be completed because the refund failed — please contact support.";

/**
 * SRS 3.5.1b — farmer self-cancellation from the Storefront's /profile (Module 7 builds the
 * caller). Three DISTINCT phases; the external Stripe call never sits inside, or straddles the
 * commit of, a DB transaction (Module 5.2's audit rule):
 *
 *   Phase 1 (own short tx): verify ownership, then the atomic conditional
 *     UPDATE ... SET status='cancelled', cancelledBy='customer'
 *     WHERE id = :orderId AND status IN ('pending','payment_confirmed')
 *     via tx.$executeRaw. Zero rows => staff already moved it on (e.g. to processing) =>
 *     { success: false, error: "already_processing" } and nothing else happens.
 *   Phase 2 (NO tx): Stripe refund — only for a payment_confirmed order (a pending order took no
 *     payment, so Phase 2 is skipped). On failure: revert status to payment_confirmed, AuditLog +
 *     staff alert, { success: false, error: "refund_failed" }. Phase 3 never runs.
 *   Phase 3 (own short tx): restore stock at most once (stockRestoredAt guard), then — after
 *     commit — notify tenant staff and the customer.
 */
export async function attemptCustomerCancellation(
  orderId: string,
  customerId: string
): Promise<{ success: boolean; error?: string; message?: string }> {
  // The customer's own tenant (SECURITY DEFINER lookup, Module 3.1) — RLS then confines every
  // query below to that tenant, so a customer can never touch another tenant's order.
  const tenantId = await resolveUserTenantId(customerId);
  if (!tenantId) return { success: false, error: "not_found", message: "Order not found." };

  // F-2417: a paid Checkout Session whose webhook has not arrived yet leaves the order "pending". Cancelling then would refund a payment the
  // customer just made (and the Stripe fee is lost), so ask Stripe first and refuse while the payment is being confirmed. Best effort: a Stripe
  // read error falls through to the normal flow (the late-payment auto-refund remains the safety net).
  const pre = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id: orderId, tenantId, customerId }, select: { status: true, stripeCheckoutSessionId: true } })
  );
  if (pre?.status === "pending" && pre.stripeCheckoutSessionId) {
    try {
      const session = await getStripe().checkout.sessions.retrieve(pre.stripeCheckoutSessionId);
      if (session.status === "complete") {
        return { success: false, error: "payment_processing", message: "Your payment is being confirmed. Please check this order again in a minute; if you still want to cancel, you can then." };
      }
    } catch {
      /* unreachable Stripe: continue with the normal cancellation */
    }
  }

  // ---- Phase 1 -------------------------------------------------------------------------
  const phase1 = await withTenantContext(tenantId, async (tx) => {
    // Lock first so the status we record as "previous" is exactly the one the guarded UPDATE
    // below acts on (a webhook can't flip pending -> payment_confirmed in between, which would
    // otherwise make us skip a refund that was owed).
    const order = await lockOrder(tx, orderId);
    if (!order || order.tenantId !== tenantId || order.customerId !== customerId) {
      return { kind: "not_found" as const };
    }
    const affected = await tx.$executeRaw`
      UPDATE "Order"
      SET status = 'cancelled', "cancelledBy" = 'customer'
      WHERE id = ${orderId} AND "customerId" = ${customerId} AND status IN ('pending', 'payment_confirmed')
    `;
    if (affected === 0) {
      return { kind: "rejected" as const, status: order.status, cancelledBy: order.cancelledBy };
    }
    const details = await tx.order.findUnique({
      where: { id: orderId },
      select: { stripePaymentIntentId: true, total: true, currency: true },
    });
    // Status is committed BEFORE the Stripe refund: leave a durable refund_pending marker so a
    // crash between phases is visible (a reconciliation sweep can find cancelled + pending rows).
    if (order.status === "payment_confirmed" && details?.stripePaymentIntentId) {
      // Durable marker the reconciliation sweep reads (cancelled + refundPendingAt + refundedAmount < total).
      await tx.order.update({ where: { id: orderId }, data: { refundPendingAt: new Date() } });
      await writeOrderAudit(tx, {
        tenantId,
        orderId,
        action: AUDIT_ACTIONS.ORDER_REFUND_INITIATED,
        actorUserId: customerId,
        actorNameSnapshot: "customer",
        metadata: { flow: "customer_cancellation", phase: "refund_pending", amount: "full" },
      });
    }
    return {
      kind: "cancelled" as const,
      previousStatus: order.status,
      stripePaymentIntentId: details?.stripePaymentIntentId ?? null,
      total: Number(details?.total ?? 0),
      currency: details?.currency ?? "USD",
    };
  });

  if (phase1.kind === "not_found") return { success: false, error: "not_found", message: "Order not found." };
  if (phase1.kind === "rejected") {
    if (phase1.status === "cancelled" && phase1.cancelledBy === "customer") {
      return { success: false, error: "already_cancelled", message: "This order has already been cancelled." };
    }
    // Audit B (SD-311): the generic "already begun processing" text was shown for every non-cancellable status, which is false for these.
    const s = phase1.status as string;
    if (s === "payment_confirmed_oversold") return { success: false, error: "already_processing", message: "There was an availability problem with this order. The store has been alerted and will contact you about a refund. You do not need to cancel it yourself." };
    if (s === "cancelled" || s === "refunded") return { success: false, error: "already_processing", message: "This order has already been cancelled or refunded." };
    if (s === "delivered") return { success: false, error: "already_processing", message: "This order has been delivered. If there is a problem, request a return from the order page." };
    if (s === "shipped") return { success: false, error: "already_processing", message: "This order has already shipped. Once it arrives you can request a return, or contact support." };
    if (s === "disputed") return { success: false, error: "already_processing", message: "This order is under a payment dispute and cannot be cancelled here. Please contact support." };
    return { success: false, error: "already_processing", message: ALREADY_PROCESSING_MESSAGE };
  }

  // A-014: a cancelled PENDING order must not stay payable: retire its open Stripe Checkout Session (best effort, outside any transaction).
  if (phase1.previousStatus === "pending") await expireOpenCheckoutSession(tenantId, orderId);

  // ---- Phase 2 (outside any transaction) -----------------------------------------------
  // No PaymentIntent = paid off-platform: nothing to refund through Stripe (staff settle it).
  if (phase1.previousStatus === "payment_confirmed" && phase1.stripePaymentIntentId) {
    let refundError: string | null = null;
    try {
      // Module 8.5: the single shared refund function (replaces the 6.5 unwired call).
      // Stripe replays a cached failure for the same key for 24h: a retry after a failed attempt (the
      // customer cancelled, the refund failed, the order reverted, they cancel again) moves to a new key
      // generation = failed customer-cancellation refunds already audited.
      const keyVersion = await withTenantContext(tenantId, (tx) =>
        tx.auditLog.count({
          where: { tenantId, targetType: "Order", targetId: orderId, action: AUDIT_ACTIONS.ORDER_REFUND_FAILED, metadata: { path: ["flow"], equals: "customer_cancellation" } },
        })
      ).catch(() => 0);
      const result = await issueRefund({ tenantId, orderId, amount: "full", initiatedBy: "customer", actorUserId: customerId, keyVersion });
      if (!result.success && result.error !== "already_fully_refunded") refundError = result.error ?? "refund_failed";
    } catch (err) {
      refundError = err instanceof Error ? err.message : String(err);
    }

    if (refundError !== null) {
      // Module 8.4 (B3b/B13): a "failed" refund may really have succeeded (lost response, webhook won
      // the race). Resolve the truth BEFORE reverting.
      const truth = await resolveAmbiguousRefundFailure(tenantId, orderId, phase1.stripePaymentIntentId);
      if (truth === "refunded") {
        refundError = null;
      } else if (truth === "unknown") {
        // Could not verify: do NOT revert (could strand a refunded customer on an active order). Keep
        // cancelled + refundPendingAt; the reconciliation sweep retries/validates the refund.
        await withTenantContext(tenantId, (tx) =>
          writeOrderAudit(tx, {
            tenantId,
            orderId,
            action: AUDIT_ACTIONS.ORDER_REFUND_FAILED,
            actorUserId: customerId,
            actorNameSnapshot: "customer",
            metadata: { flow: "customer_cancellation", error: refundError, revertedTo: null, needsManualReview: false, outcome: "unverified_left_cancelled_pending" },
          })
        );
        await enqueueStaffOrderAlert({ orderId, tenantId, kind: "refund_failed", detail: `unverified: ${refundError}` });
        return { success: false, error: "refund_unverified", message: REFUND_UNVERIFIED_MESSAGE };
      }
    }

    if (refundError !== null) {
      const reverted = await withTenantContext(tenantId, async (tx) => {
        // Re-read under the lock: a charge.refunded webhook may have fully refunded it meanwhile.
        const locked = await lockOrder(tx, orderId);
        if (locked && Number(locked.refundedAmount) >= Number(locked.total)) return "refunded_meanwhile" as const;
        const ok = await revertStatusAfterFailedRefund(tx, orderId, "cancelled", "payment_confirmed", { cancelledBy: null, refundPendingAt: null });
        await writeOrderAudit(tx, {
          tenantId,
          orderId,
          action: AUDIT_ACTIONS.ORDER_REFUND_FAILED,
          actorUserId: customerId,
          actorNameSnapshot: "customer",
          metadata: { flow: "customer_cancellation", error: refundError, revertedTo: ok ? "payment_confirmed" : null, needsManualReview: !ok },
        });
        return ok ? ("reverted" as const) : ("not_reverted" as const);
      });
      if (reverted !== "refunded_meanwhile") {
        await enqueueStaffOrderAlert({ orderId, tenantId, kind: "refund_failed", detail: refundError });
        return { success: false, error: "refund_failed", message: REFUND_FAILED_MESSAGE };
      }
    }
  }

  // ---- Phase 3 -------------------------------------------------------------------------
  // Refund succeeded (or none was owed). A failure here must not undo the cancellation: the order is
  // already cancelled and refunded, and finalizeCustomerCancellation is idempotent, so the
  // reconciliation sweep recovers any crash/throw (Module 8.4 B1).
  const refunded = phase1.previousStatus === "payment_confirmed" && !!phase1.stripePaymentIntentId;
  try {
    await finalizeCustomerCancellation(orderId, tenantId, { force: true, customerId, previousStatus: phase1.previousStatus, refunded });
  } catch (err) {
    console.error(`[customer-cancel] phase 3 failed for order ${orderId}; the reconciliation sweep will finish it:`, err);
  }
  return { success: true };
}

export const REFUND_UNVERIFIED_MESSAGE =
  "Your order is cancelled and we are confirming your refund with the payment provider. You will get an email once it is done - no need to try again.";

/**
 * Module 8.4 (B3b): mockable seam. Given the order's PaymentIntent, reports whether Stripe says it is
 * already fully refunded ("refunded"), definitely not ("not_refunded"), or could not be determined
 * ("unknown"). Tests replace it with setRefundStateCheckerForTests; production reads Stripe.
 */
export type RefundStateChecker = (paymentIntentId: string) => Promise<"refunded" | "not_refunded" | "unknown">;

const defaultRefundStateChecker: RefundStateChecker = async (paymentIntentId) => {
  try {
    const pi = await getStripe().paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
    const charge = pi.latest_charge;
    if (!charge || typeof charge === "string") return "unknown";
    return charge.amount > 0 && charge.amount_refunded >= charge.amount ? "refunded" : "not_refunded";
  } catch {
    return "unknown";
  }
};

let refundStateChecker: RefundStateChecker = defaultRefundStateChecker;

/** Test seam only. Pass null to restore the real Stripe-backed checker. */
export function setRefundStateCheckerForTests(checker: RefundStateChecker | null): void {
  refundStateChecker = checker ?? defaultRefundStateChecker;
}

/** DB (webhook-confirmed) first, then Stripe: is this order's payment already fully refunded? */
async function resolveAmbiguousRefundFailure(
  tenantId: string,
  orderId: string,
  paymentIntentId: string
): Promise<"refunded" | "not_refunded" | "unknown"> {
  const row = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id: orderId, tenantId }, select: { total: true, refundedAmount: true } })
  );
  if (row && Number(row.refundedAmount) >= Number(row.total) && Number(row.total) > 0) return "refunded";
  try {
    return await refundStateChecker(paymentIntentId);
  } catch {
    return "unknown";
  }
}

/**
 * Phase 3 of a customer cancellation as a standalone, IDEMPOTENT, crash-recoverable step (Module 8.4
 * B1 / 8.5 B4). Safe to call any number of times and from any caller - the sweep, a refund webhook:
 * clears the refund-pending marker, restores stock at most once (stockRestoredAt claim), writes the
 * ORDER_CUSTOMER_CANCELLED audit row once, then (after commit) enqueues the deduplicated staff alert
 * and customer notification.
 *
 * Only acts on a customer-cancelled order. Unless `force` (the caller just saw the refund succeed),
 * an order whose stock had been decremented and that has a PaymentIntent is finalized only once the
 * webhook-confirmed refundedAmount covers the total - stock must not return to the shelf before the
 * money has gone back.
 *
 * RECONCILIATION HOOK (lib/reconciliation is not edited here): after a successful refund retry, or for
 * every id from findCustomerCancellationsNeedingFinalize(tenantId), call
 * finalizeCustomerCancellation(orderId, tenantId).
 */
export async function finalizeCustomerCancellation(
  orderId: string,
  tenantId: string,
  opts: { force?: boolean; customerId?: string; previousStatus?: OrderStatus; refunded?: boolean } = {}
): Promise<{ finalized: boolean; restored: boolean }> {
  const out = await withTenantContext(tenantId, async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (!order || order.tenantId !== tenantId) return { finalized: false, restored: false };
    if (order.status !== "cancelled" || order.cancelledBy !== "customer") return { finalized: false, restored: false };
    const refundOwed = order.stockDecrementedAt !== null && !!order.stripePaymentIntentId;
    if (!opts.force && refundOwed && !(Number(order.refundedAmount) >= Number(order.total))) {
      return { finalized: false, restored: false };
    }
    await tx.order.updateMany({ where: { id: orderId, refundPendingAt: { not: null } }, data: { refundPendingAt: null } });
    const { restored } = await restoreOrderStockOnce(tx, orderId, tenantId);
    const already = await tx.auditLog.findFirst({
      where: { tenantId, targetType: "Order", targetId: orderId, action: AUDIT_ACTIONS.ORDER_CUSTOMER_CANCELLED },
      select: { id: true },
    });
    if (!already) {
      await writeOrderAudit(tx, {
        tenantId,
        orderId,
        action: AUDIT_ACTIONS.ORDER_CUSTOMER_CANCELLED,
        actorUserId: opts.customerId ?? order.customerId,
        actorNameSnapshot: "customer",
        metadata: {
          from: opts.previousStatus ?? (order.stockDecrementedAt ? "payment_confirmed" : "pending"),
          refunded: opts.refunded ?? refundOwed,
        },
      });
    }
    return { finalized: true, restored };
  });
  if (out.finalized) {
    // Both carry deterministic dedup ids, so a replay never double-sends.
    await enqueueStaffOrderAlert({ orderId, tenantId, kind: "customer_cancelled" });
    await enqueueOrderStatusNotification({ orderId, tenantId, status: "cancelled" });
  }
  return out;
}

/**
 * For the reconciliation sweep: customer-cancelled orders whose stock was decremented but never
 * restored (Phase 3 never ran). Feed each id to finalizeCustomerCancellation, which holds back any
 * whose refund has not actually landed yet.
 */
export async function findCustomerCancellationsNeedingFinalize(tenantId: string, limit = 50): Promise<string[]> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.order.findMany({
      where: { tenantId, status: "cancelled", cancelledBy: "customer", stockDecrementedAt: { not: null }, stockRestoredAt: null },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
    return rows.map((r) => r.id);
  });
}

/**
 * Recovery path for a cancelled/refunded order whose stock restoration never ran (e.g. Phase 3
 * of attemptCustomerCancellation crashed after the refund had already succeeded). Safe to call
 * any number of times — restoreOrderStockOnce's stockRestoredAt claim makes every call after the
 * first a no-op.
 */
export async function restoreCancelledOrderStock(orderId: string, tenantId: string): Promise<{ restored: boolean }> {
  return withTenantContext(tenantId, async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (!order || order.tenantId !== tenantId) return { restored: false };
    if (order.status !== "cancelled" && order.status !== "refunded") return { restored: false };
    return restoreOrderStockOnce(tx, orderId, tenantId);
  });
}

/**
 * The payment_confirmed_oversold "Refund & Cancel" resolution (6.5 UI Reference). Same phase
 * discipline as attemptCustomerCancellation: Phase 1 claims the order through the gate
 * (oversold -> refunded — legal ONLY from payment_confirmed_oversold), Phase 2 calls Stripe with
 * no transaction open, and a refund failure reverts to payment_confirmed_oversold. Claiming first
 * means two staff members clicking at once can never both trigger a refund.
 * Stock: an oversold order never had stock decremented, so there is nothing to restore.
 */
export async function refundAndCancelOversoldOrder(
  orderId: string,
  context: { tenantId: string; actorUserId?: string; actorNameSnapshot?: string }
): Promise<TransitionResult> {
  const { tenantId } = context;
  const phase1 = await withTenantContext(tenantId, async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (!order || order.tenantId !== tenantId) {
      return { result: { success: false, error: "not_found", message: "Order not found." } as TransitionResult };
    }
    if (order.status !== "payment_confirmed_oversold") {
      return {
        result: {
          success: false,
          error: "invalid_transition",
          message: "Refund & Cancel is only available for oversold orders.",
          status: order.status,
        } as TransitionResult,
      };
    }
    // No Stripe payment => nothing Stripe can refund. Reject BEFORE claiming the order, so this
    // never becomes a claim -> Stripe "no_payment_intent" failure -> revert + staff-alert cycle
    // (the old always-fails dead end). Such an order is closed via cancelOversoldOrderWithoutRefund.
    if (!order.stripePaymentIntentId) {
      return {
        result: {
          success: false,
          error: "no_payment_intent",
          message:
            "This order has no Stripe payment to refund (it was paid off-platform). Use \"Cancel — No Refund Needed\" instead, and refund the customer directly if you took their payment.",
          status: order.status,
        } as TransitionResult,
      };
    }
    const { tenantId: _t, ...result } = await runTransition(
      tx,
      orderId,
      "refunded",
      { ...context, initiator: "oversold_resolution" },
      { refundIssuedByCaller: true }
    );
    void _t;
    const details = await tx.order.findUnique({
      where: { id: orderId },
      select: { stripePaymentIntentId: true, total: true, currency: true },
    });
    if (result.success) {
      await tx.order.update({ where: { id: orderId }, data: { refundPendingAt: new Date() } });
      await writeOrderAudit(tx, {
        tenantId,
        orderId,
        action: AUDIT_ACTIONS.ORDER_REFUND_INITIATED,
        actorUserId: context.actorUserId,
        actorNameSnapshot: context.actorNameSnapshot ?? "staff",
        metadata: { flow: "oversold_refund_and_cancel", phase: "refund_pending", amount: "full" },
      });
    }
    return { result, details };
  });
  if (!phase1.result.success || !phase1.details) return phase1.result;

  let refundError: string | null = null;
  try {
    const refund = await issueRefund({
      tenantId,
      orderId,
      amount: "full",
      initiatedBy: "staff",
      actorUserId: context.actorUserId,
      actorName: context.actorNameSnapshot,
    });
    // Already fully refunded (e.g. a retry after a webhook lag, or a Stripe-dashboard refund) is the
    // outcome we wanted: keep the order refunded instead of reverting it to oversold.
    if (!refund.success && refund.error !== "already_fully_refunded") refundError = refund.error ?? "refund_failed";
  } catch (err) {
    refundError = err instanceof Error ? err.message : String(err);
  }

  // Module 8.4 (B13): a "failed" refund may really have gone through - check before reverting.
  if (refundError !== null && phase1.details.stripePaymentIntentId) {
    const truth = await resolveAmbiguousRefundFailure(tenantId, orderId, phase1.details.stripePaymentIntentId);
    if (truth === "refunded") refundError = null;
    else if (truth === "unknown") {
      await enqueueStaffOrderAlert({ orderId, tenantId, kind: "refund_failed", detail: `unverified: ${refundError}` });
      return {
        success: false,
        error: "refund_unverified",
        message: "The refund could not be confirmed yet. The order stays marked refunded while it is verified - do not retry; check again shortly.",
        status: "refunded",
      };
    }
  }

  if (refundError !== null) {
    await withTenantContext(tenantId, async (tx) => {
      const reverted = await revertStatusAfterFailedRefund(tx, orderId, "refunded", "payment_confirmed_oversold", { refundPendingAt: null });
      await writeOrderAudit(tx, {
        tenantId,
        orderId,
        action: AUDIT_ACTIONS.ORDER_REFUND_FAILED,
        actorUserId: context.actorUserId,
        actorNameSnapshot: context.actorNameSnapshot ?? "staff",
        metadata: { flow: "oversold_refund_and_cancel", error: refundError, revertedTo: reverted ? "payment_confirmed_oversold" : null, needsManualReview: !reverted },
      });
    });
    await enqueueStaffOrderAlert({ orderId, tenantId, kind: "refund_failed", detail: refundError });
    return {
      success: false,
      error: "refund_failed",
      message: "The Stripe refund failed, so the order was left as oversold. Please try again or contact support.",
      status: "payment_confirmed_oversold",
    };
  }

  await withTenantContext(tenantId, (tx) =>
    tx.order.updateMany({ where: { id: orderId, refundPendingAt: { not: null } }, data: { refundPendingAt: null } })
  );
  await enqueueOrderStatusNotification({ orderId, tenantId, status: "refunded" });
  return { success: true, status: "refunded", changed: true };
}

export const NO_REFUND_CLOSE_NOTE_PREFIX = "Oversold order closed without a Stripe refund (no online payment on record).";

/**
 * The payment_confirmed_oversold "Cancel — No Refund Needed" resolution: for an oversold order
 * with NO Stripe PaymentIntent (typically a manual order marked paid off-platform), where
 * refundAndCancelOversoldOrder can never succeed because there is nothing to refund through Stripe.
 *
 * ONE short transaction, no external call at all (so no phase split is needed):
 *   - goes through runTransition (the same gate as transitionOrderStatus) with initiator
 *     "oversold_resolution" and cancelledBy "staff" — the gate rejects it unless the order is
 *     currently payment_confirmed_oversold AND has no PaymentIntent;
 *   - stock: the gate's -> cancelled branch calls restoreOrderStockOnce on the SAME tx (6.4's
 *     restoreStock, stockRestoredAt claim). An oversold order never had stock decremented
 *     (stockDecrementedAt is NULL), so in practice this restores nothing — correctly: restoring
 *     stock that was never taken would inflate counts;
 *   - the staff's required reason is recorded as an OrderNote (same attribution as manual order
 *     entry's off-platform payment note) plus a dedicated AuditLog row.
 * The customer status notification is enqueued strictly after commit.
 */
export async function cancelOversoldOrderWithoutRefund(
  orderId: string,
  context: { tenantId: string; actorUserId: string; actorNameSnapshot: string; reason: string }
): Promise<TransitionResult> {
  const { tenantId, reason } = context;
  const outcome = await withTenantContext(tenantId, async (tx) => {
    const { tenantId: _t, ...result } = await runTransition(tx, orderId, "cancelled", {
      tenantId,
      actorUserId: context.actorUserId,
      actorNameSnapshot: context.actorNameSnapshot,
      cancelledBy: "staff",
      initiator: "oversold_resolution",
    });
    void _t;
    // A same-status no-op (already cancelled) is NOT a successful close-out of an oversold order
    // — someone else already resolved it — so report it as a conflict and write nothing.
    if (!result.success || !result.changed) {
      return result.success
        ? ({ success: false, error: "invalid_transition", message: "This order is no longer oversold.", status: result.status } as TransitionResult)
        : result;
    }
    await tx.orderNote.create({
      data: {
        orderId,
        authorUserId: context.actorUserId,
        authorNameSnapshot: context.actorNameSnapshot,
        body: `${NO_REFUND_CLOSE_NOTE_PREFIX}\nReason: ${reason}`,
      },
    });
    await writeOrderAudit(tx, {
      tenantId,
      orderId,
      action: AUDIT_ACTIONS.ORDER_OVERSOLD_CANCELLED_NO_REFUND,
      actorUserId: context.actorUserId,
      actorNameSnapshot: context.actorNameSnapshot,
      metadata: { from: "payment_confirmed_oversold", to: "cancelled", refunded: false, reason },
    });
    return result;
  });
  if (outcome.success && outcome.changed) {
    await enqueueOrderStatusNotification({ orderId, tenantId, status: "cancelled" });
  }
  return outcome;
}

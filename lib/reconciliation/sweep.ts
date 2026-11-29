import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { toMinorUnits } from "@/lib/checkout/take-rate";
import { listOutboxTenantIds } from "@/lib/notifications/outbox";
import { logErr } from "@/lib/payments/log-err";

// K2 - hourly reconciliation sweep. Everything here is idempotent and isolated per item/tenant: a
// failure is logged into the result and never stops the rest of the sweep. All Stripe / handler
// access goes through `SweepDeps` so it can be exercised with a mocked Stripe client.

export const PAYMENT_LOOKBACK_MS = 48 * 60 * 60_000;
/** Younger than this = the normal webhook / phase-2 refund is probably still in flight. */
export const SETTLE_GRACE_MS = 10 * 60_000;
export const REFUND_MAX_ATTEMPTS = 5;
const WEBHOOK_REPLAY_WINDOW_MS = 7 * 24 * 60 * 60_000;
const MAX_SESSIONS = 500;
const MAX_REPLAY_EVENTS = 200;
const REFUND_BATCH = 50;
const REFUND_PAGE = 100;
const REFUND_SCAN_PAGES = 10;

export interface SweepDeps {
  /** null = Stripe not configured (sweep part (a) exits cleanly). */
  listPaidSessions: ((sinceUnix: number) => Promise<Stripe.Checkout.Session[]>) | null;
  confirmPayment: (event: Stripe.Event) => Promise<void>;
  issueRefund: (p: {
    tenantId: string;
    orderId: string;
    amount: "full";
    initiatedBy: "system";
    /** Retry generation: a new Stripe idempotency key per attempt so a cached failure is never replayed. */
    keyVersion?: number;
  }) => Promise<{ success: boolean; error?: string }>;
  alertRefundFailed: (p: { orderId: string; tenantId: string; detail: string }) => Promise<unknown>;
  replayRefundEvent: (event: Stripe.Event) => Promise<void>;
  replayDisputeEvent: (event: Stripe.Event) => Promise<void>;
  /** Phase 3 of a customer cancellation (idempotent; holds back until the refund landed). Optional for old fakes. */
  finalizeCancellation?: (orderId: string, tenantId: string) => Promise<{ finalized: boolean; restored: boolean }>;
  /** Customer-cancelled orders whose stock was never restored. */
  findCancellationsNeedingFinalize?: (tenantId: string) => Promise<string[]>;
}

export async function defaultSweepDeps(): Promise<SweepDeps> {
  const [{ getStripe }, pc, ir, refundH, disputeH, notif, sm] = await Promise.all([
    import("@/lib/stripe/client"),
    import("@/lib/stripe/handlers/payment-confirmation"),
    import("@/lib/payments/issue-refund"),
    import("@/lib/stripe/handlers/refund"),
    import("@/lib/stripe/handlers/dispute"),
    import("@/lib/orders/notifications"),
    import("@/lib/orders/state-machine"),
  ]);
  return {
    listPaidSessions: process.env.STRIPE_SECRET_KEY
      ? async (sinceUnix) => {
          const out: Stripe.Checkout.Session[] = [];
          for await (const s of getStripe().checkout.sessions.list({ created: { gte: sinceUnix }, limit: 100 })) {
            if (s.status === "complete" && (s.payment_status === "paid" || s.payment_status === "no_payment_required")) out.push(s);
            if (out.length >= MAX_SESSIONS) break;
          }
          return out;
        }
      : null,
    confirmPayment: pc.handlePaymentConfirmation,
    issueRefund: ir.issueRefund,
    alertRefundFailed: (p) => notif.enqueueStaffOrderAlert({ ...p, kind: "refund_failed" }),
    replayRefundEvent: refundH.handleChargeRefunded,
    replayDisputeEvent: disputeH.handleDisputeWebhook,
    finalizeCancellation: sm.finalizeCustomerCancellation,
    findCancellationsNeedingFinalize: sm.findCustomerCancellationsNeedingFinalize,
  };
}

export interface SweepResult {
  payments: { checked: number; confirmed: number; failed: number; skipped?: string };
  refunds: { tenants: number; retried: number; succeeded: number; failed: number; alerted: number; cleared: number; finalized?: number };
  replays: { checked: number; replayed: number; failed: number };
  errors: string[];
}

export function emptyResult(): SweepResult {
  return {
    payments: { checked: 0, confirmed: 0, failed: 0 },
    refunds: { tenants: 0, retried: 0, succeeded: 0, failed: 0, alerted: 0, cleared: 0 },
    replays: { checked: 0, replayed: 0, failed: 0 },
    errors: [],
  };
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

// ---- (a) paid Stripe sessions whose order is still pending ---------------------------------
export async function reconcilePendingPayments(deps: SweepDeps, now: Date, result: SweepResult): Promise<void> {
  if (!deps.listPaidSessions) {
    result.payments.skipped = "stripe_not_configured";
    return;
  }
  let sessions: Stripe.Checkout.Session[];
  try {
    sessions = await deps.listPaidSessions(Math.floor((now.getTime() - PAYMENT_LOOKBACK_MS) / 1000));
  } catch (err) {
    result.errors.push(`list_sessions: ${msg(err)}`);
    result.payments.skipped = "stripe_list_failed";
    return;
  }
  for (const session of sessions) {
    try {
      const orderId = session.client_reference_id;
      if (!orderId) continue;
      if (session.created * 1000 > now.getTime() - SETTLE_GRACE_MS) continue;
      result.payments.checked++;
      const rows = await prisma.$queryRaw<{ tenant_id: string | null }[]>`
        SELECT * FROM get_order_tenant_context(${orderId})
      `;
      const tenantId = rows[0]?.tenant_id;
      if (!tenantId) continue;
      const order = await withTenantContext(tenantId, (tx) =>
        tx.order.findFirst({ where: { id: orderId, tenantId }, select: { status: true } })
      );
      if (!order || order.status !== "pending") continue;

      await deps.confirmPayment({
        id: `evt_reconcile_${session.id}`,
        type: "checkout.session.completed",
        object: "event",
        data: { object: session },
      } as unknown as Stripe.Event);

      const after = await withTenantContext(tenantId, async (tx) => {
        const o = await tx.order.findFirst({ where: { id: orderId, tenantId }, select: { status: true } });
        if (o && o.status !== "pending") {
          await tx.auditLog.create({
            data: {
              actorNameSnapshot: "system",
              tenantId,
              action: AUDIT_ACTIONS.ORDER_RECONCILED_PAYMENT,
              targetType: "Order",
              targetId: orderId,
              metadata: { sessionId: session.id, from: "pending", to: o.status },
            },
          });
        }
        return o;
      });
      if (after && after.status !== "pending") result.payments.confirmed++;
    } catch (err) {
      result.payments.failed++;
      result.errors.push(`payment ${session.id}: ${msg(err)}`);
    }
  }
}

// ---- (b) app-cancelled orders whose Stripe refund never completed --------------------------
export async function reconcilePendingRefundsForTenant(
  tenantId: string,
  deps: SweepDeps,
  now: Date,
  result: SweepResult
): Promise<void> {
  const cutoff = new Date(now.getTime() - SETTLE_GRACE_MS);
  // Fair selection: oldest marker first, and orders that already exhausted their attempts (alerted,
  // awaiting manual review) are skipped WITHOUT consuming the batch, so they cannot starve newer ones.
  const orders: { id: string; total: unknown; refundedAmount: unknown; currency: string }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < REFUND_SCAN_PAGES && orders.length < REFUND_BATCH; page++) {
    const rows = await withTenantContext(tenantId, (tx) =>
      tx.order.findMany({
        where: { tenantId, refundPendingAt: { not: null, lte: cutoff } },
        select: { id: true, total: true, refundedAmount: true, currency: true },
        orderBy: [{ refundPendingAt: "asc" }, { id: "asc" }],
        take: REFUND_PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      })
    );
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1].id;
    const exhausted = await withTenantContext(tenantId, (tx) =>
      tx.auditLog.groupBy({
        by: ["targetId"],
        where: { tenantId, targetType: "Order", targetId: { in: rows.map((r) => r.id) }, action: AUDIT_ACTIONS.ORDER_RECONCILE_REFUND_FAILED },
        _count: { _all: true },
      })
    );
    const dead = new Set(exhausted.filter((g) => g._count._all >= REFUND_MAX_ATTEMPTS).map((g) => g.targetId));
    for (const r of rows) {
      if (!dead.has(r.id) && orders.length < REFUND_BATCH) orders.push(r);
    }
    if (rows.length < REFUND_PAGE) break;
  }
  for (const o of orders) {
    try {
      const fullyRefunded = toMinorUnits(Number(o.refundedAmount), o.currency) >= toMinorUnits(Number(o.total), o.currency);
      if (fullyRefunded) {
        await clearMarker(tenantId, o.id);
        await finalizeIfCustomerCancelled(deps, tenantId, o.id);
        result.refunds.cleared++;
        continue;
      }
      const failures = await withTenantContext(tenantId, (tx) =>
        tx.auditLog.count({
          where: { tenantId, targetType: "Order", targetId: o.id, action: AUDIT_ACTIONS.ORDER_RECONCILE_REFUND_FAILED },
        })
      );
      if (failures >= REFUND_MAX_ATTEMPTS) continue; // already alerted; needs manual review
      result.refunds.retried++;
      let error: string | null = null;
      try {
        const r = await deps.issueRefund({ tenantId, orderId: o.id, amount: "full", initiatedBy: "system", keyVersion: failures + 1 });
        if (!r.success && r.error !== "already_fully_refunded") error = r.error ?? "refund_failed";
      } catch (err) {
        error = msg(err);
      }
      if (error === null) {
        await clearMarker(tenantId, o.id);
        await finalizeIfCustomerCancelled(deps, tenantId, o.id);
        await withTenantContext(tenantId, (tx) =>
          tx.auditLog.create({
            data: {
              actorNameSnapshot: "system",
              tenantId,
              action: AUDIT_ACTIONS.ORDER_RECONCILE_REFUND_RETRIED,
              targetType: "Order",
              targetId: o.id,
              metadata: { attempt: failures + 1 },
            },
          })
        );
        result.refunds.succeeded++;
        continue;
      }
      const attempt = failures + 1;
      await withTenantContext(tenantId, (tx) =>
        tx.auditLog.create({
          data: {
            actorNameSnapshot: "system",
            tenantId,
            action: AUDIT_ACTIONS.ORDER_RECONCILE_REFUND_FAILED,
            targetType: "Order",
            targetId: o.id,
            metadata: { attempt, maxAttempts: REFUND_MAX_ATTEMPTS, error, needsManualReview: attempt >= REFUND_MAX_ATTEMPTS },
          },
        })
      );
      result.refunds.failed++;
      if (attempt >= REFUND_MAX_ATTEMPTS) {
        await deps.alertRefundFailed({ orderId: o.id, tenantId, detail: `Automatic refund retry failed ${attempt} times: ${error}` });
        result.refunds.alerted++;
      }
    } catch (err) {
      result.errors.push(`refund ${tenantId}/${o.id}: ${msg(err)}`);
    }
  }
}

/** Finish a customer cancellation whose refund has landed (restores stock once). Never throws. */
async function finalizeIfCustomerCancelled(deps: SweepDeps, tenantId: string, orderId: string): Promise<void> {
  if (!deps.finalizeCancellation) return;
  try {
    await deps.finalizeCancellation(orderId, tenantId);
  } catch (err) {
    logErr(`[sweep] finalize cancellation ${orderId} failed:`, err);
  }
}

/** Customer-cancelled orders whose Phase 3 never ran (crash after the refund): finalize each. */
async function finalizeStrandedCancellations(tenantId: string, deps: SweepDeps, result: SweepResult): Promise<void> {
  if (!deps.findCancellationsNeedingFinalize || !deps.finalizeCancellation) return;
  const ids = await deps.findCancellationsNeedingFinalize(tenantId);
  for (const id of ids) {
    try {
      const r = await deps.finalizeCancellation(id, tenantId);
      if (r.finalized) result.refunds.finalized = (result.refunds.finalized ?? 0) + 1;
    } catch (err) {
      result.errors.push(`finalize ${tenantId}/${id}: ${msg(err)}`);
    }
  }
}

async function clearMarker(tenantId: string, orderId: string): Promise<void> {
  await withTenantContext(tenantId, (tx) =>
    tx.order.updateMany({ where: { id: orderId, tenantId, refundPendingAt: { not: null } }, data: { refundPendingAt: null } })
  );
}

// ---- (c) refund/dispute events that arrived before their order could be matched ------------
export async function replayUnmatchedEvents(deps: SweepDeps, now: Date, result: SweepResult): Promise<void> {
  const events = await withPlatformContext((tx) =>
    tx.stripeWebhookEvent.findMany({
      where: {
        type: { in: ["charge.refunded", "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed"] },
        receivedAt: { gte: new Date(now.getTime() - WEBHOOK_REPLAY_WINDOW_MS), lte: new Date(now.getTime() - SETTLE_GRACE_MS) },
      },
      orderBy: { receivedAt: "desc" },
      take: MAX_REPLAY_EVENTS,
      select: { id: true, type: true, payload: true },
    })
  );
  for (const row of events) {
    try {
      const event = row.payload as unknown as Stripe.Event | null;
      if (!event?.data?.object) continue;
      const obj = event.data.object as unknown as { payment_intent?: string | { id: string } | null; amount_refunded?: number };
      const pi = typeof obj.payment_intent === "string" ? obj.payment_intent : (obj.payment_intent?.id ?? null);
      if (!pi) continue;
      result.replays.checked++;
      const found = await prisma.$queryRaw<{ order_id: string; tenant_id: string }[]>`
        SELECT * FROM get_order_by_payment_intent(${pi})
      `;
      const loc = found[0];
      if (!loc) continue; // still no order: nothing to do yet
      const order = await withTenantContext(loc.tenant_id, (tx) =>
        tx.order.findFirst({
          where: { id: loc.order_id, tenantId: loc.tenant_id },
          select: { refundedAmount: true, currency: true, disputeReason: true, disputeOutcome: true },
        })
      );
      if (!order) continue;
      if (row.type === "charge.refunded") {
        const need = obj.amount_refunded ?? 0;
        if (toMinorUnits(Number(order.refundedAmount), order.currency) >= need) continue;
        await deps.replayRefundEvent(event);
      } else {
        // Still unrecorded dispute on the order -> replay (handlers are idempotent).
        if (order.disputeReason !== null || order.disputeOutcome !== null) continue;
        await deps.replayDisputeEvent(event);
      }
      result.replays.replayed++;
    } catch (err) {
      result.replays.failed++;
      result.errors.push(`replay ${row.id}: ${msg(err)}`);
    }
  }
}

export async function runReconciliationSweep(deps?: SweepDeps, now: Date = new Date()): Promise<SweepResult> {
  const d = deps ?? (await defaultSweepDeps());
  const result = emptyResult();
  try {
    await reconcilePendingPayments(d, now, result);
  } catch (err) {
    result.errors.push(`payments: ${msg(err)}`);
  }
  try {
    const tenantIds = await listOutboxTenantIds();
    for (const tenantId of tenantIds) {
      result.refunds.tenants++;
      try {
        await reconcilePendingRefundsForTenant(tenantId, d, now, result);
        await finalizeStrandedCancellations(tenantId, d, result);
      } catch (err) {
        result.errors.push(`tenant ${tenantId}: ${msg(err)}`);
      }
    }
  } catch (err) {
    result.errors.push(`refunds: ${msg(err)}`);
  }
  try {
    await replayUnmatchedEvents(d, now, result);
  } catch (err) {
    result.errors.push(`replays: ${msg(err)}`);
  }
  return result;
}

import { platformAnalyticsDb } from "@/lib/platform-analytics-db";
import { refundAndCancelOversoldOrder } from "@/lib/orders/state-machine";
import { isOversoldOverdue, OVERSOLD_AUTO_REFUND_AFTER_HOURS } from "@/lib/orders/oversold-window";

// F-201: a customer who PAID for an order the store cannot fulfil (oversold) must not wait forever. If staff have not resolved it within
// the window, the order is refunded in full and cancelled automatically (Stripe refund + the normal oversold -> refunded transition,
// the same code path as the dashboard's "Refund & Cancel" button, so stock, discount release, emails and the audit trail stay consistent).
//
// The window counts from order creation: the customer paid within the checkout session (at most 24 h), so 72 h from creation is always at
// least ~48 h after payment. Orders without a Stripe payment (paid off-platform) and demo tenants are never touched.
const BATCH = 50;

export { isOversoldOverdue, OVERSOLD_AUTO_REFUND_AFTER_HOURS };

export interface OversoldRefundDeps {
  refund: typeof refundAndCancelOversoldOrder;
}

export async function runOversoldAutoRefund(
  now: Date = new Date(),
  deps: OversoldRefundDeps = { refund: refundAndCancelOversoldOrder },
  /** Tests only: restrict the sweep to one tenant. Production passes nothing (all tenants). */
  scope: { tenantId?: string } = {},
): Promise<{ found: number; refunded: number; failed: number; lastError?: string }> {
  const cutoff = new Date(now.getTime() - OVERSOLD_AUTO_REFUND_AFTER_HOURS * 3_600_000);
  const overdue = await platformAnalyticsDb.order.findMany({
    where: { status: "payment_confirmed_oversold", stripePaymentIntentId: { not: null }, createdAt: { lte: cutoff }, tenant: { isDemo: false }, ...(scope.tenantId ? { tenantId: scope.tenantId } : {}) },
    select: { id: true, tenantId: true },
    orderBy: { createdAt: "asc" },
    take: BATCH,
  });
  let refunded = 0;
  let failed = 0;
  let lastError: string | undefined;
  for (const o of overdue) {
    try {
      const r = await deps.refund(o.id, { tenantId: o.tenantId, actorNameSnapshot: "system:oversold-auto-refund" });
      if (r.success) refunded++;
      else {
        failed++;
        lastError = `${r.error}: ${r.message}`;
        console.error(`[oversold-auto-refund] order ${o.id} not refunded: ${lastError}`);
      }
    } catch (err) {
      failed++;
      lastError = (err as Error)?.message || (err as Error)?.name || "unknown error";
      console.error(`[oversold-auto-refund] order ${o.id} failed:`, err);
    }
  }
  return { found: overdue.length, refunded, failed, ...(lastError ? { lastError } : {}) };
}

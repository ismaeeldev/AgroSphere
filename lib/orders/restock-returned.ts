import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { restoreStock } from "@/lib/stock";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { detectZeroToPositive, signalRestocked } from "@/lib/stock-watch/crossing";
import { lockProductStocks, reconcileLowStockCrossings, runBookkeepingIsolated } from "./low-stock-crossing";
import { planRestock, RESTOCKABLE_ORDER_STATUSES, type RestockRequest } from "./restock-plan";

export type RestockResult = { ok: true; units: number } | { ok: false; code: "not_found" | "not_restockable" | "invalid"; error: string };

class RestockConflictError extends Error {}

/**
 * F-414: staff return sealed units of a shipped/delivered order to stock. Safe against double counting: each line has a
 * restockedQuantity counter claimed with a conditional UPDATE (never exceeds the ordered quantity), and orders whose stock was
 * already restored automatically (pre-shipment cancel/refund) or never taken (oversold) are refused.
 */
export async function restockReturnedItems(
  tenantId: string,
  orderId: string,
  requests: readonly RestockRequest[],
  actor: { id: string; name: string }
): Promise<RestockResult> {
  try {
    return await withTenantContext(tenantId, async (tx): Promise<RestockResult> => {
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        select: {
          id: true,
          status: true,
          stockDecrementedAt: true,
          stockRestoredAt: true,
          items: { select: { id: true, productId: true, quantity: true, restockedQuantity: true } },
        },
      });
      if (!order) return { ok: false, code: "not_found", error: "Order not found." };
      if (!(RESTOCKABLE_ORDER_STATUSES as readonly string[]).includes(order.status)) {
        return { ok: false, code: "not_restockable", error: "Only shipped, delivered, refunded or cancelled orders can have items returned to stock." };
      }
      if (!order.stockDecrementedAt) return { ok: false, code: "not_restockable", error: "Stock was never taken for this order, so there is nothing to return." };
      if (order.stockRestoredAt) return { ok: false, code: "not_restockable", error: "Stock for this order was already returned automatically." };
      const plan = planRestock(order.items, requests);
      if (!plan.ok) return { ok: false, code: "invalid", error: plan.error };

      const byId = new Map(order.items.map((i) => [i.id, i]));
      const productIds = [...new Set(plan.lines.map((l) => byId.get(l.orderItemId)!.productId))].sort();
      const watchBefore = await runBookkeepingIsolated(tx, "lock stock before manual restock", () => lockProductStocks(tx, tenantId, productIds), new Map<string, number>());
      let units = 0;
      for (const line of plan.lines) {
        const item = byId.get(line.orderItemId)!;
        // Conditional claim: only succeeds while restocked + requested <= ordered (a concurrent request loses).
        const claimed = await tx.orderItem.updateMany({
          where: { id: item.id, orderId, restockedQuantity: { lte: item.quantity - line.quantity } },
          data: { restockedQuantity: { increment: line.quantity } },
        });
        if (claimed.count !== 1) throw new RestockConflictError();
        await restoreStock(tx, item.productId, line.quantity, { orderId, reason: "returned" });
        units += line.quantity;
      }
      const crossed = await runBookkeepingIsolated(tx, "detect back-in-stock after manual restock", () => detectZeroToPositive(tx, tenantId, watchBefore, productIds), [] as string[]);
      await signalRestocked(tenantId, crossed);
      await runBookkeepingIsolated(tx, "resolve low-stock events after manual restock", () => reconcileLowStockCrossings(tx, tenantId, productIds, { source: "order_restored", resolveOnly: true }), null);
      await tx.auditLog.create({
        data: {
          tenantId,
          actorUserId: actor.id,
          actorNameSnapshot: actor.name,
          action: AUDIT_ACTIONS.ORDER_ITEMS_RESTOCKED,
          targetType: "Order",
          targetId: orderId,
          metadata: { units, lines: plan.lines.map((l) => ({ orderItemId: l.orderItemId, quantity: l.quantity })) } as Prisma.InputJsonValue,
        },
      });
      return { ok: true, units };
    });
  } catch (e) {
    if (e instanceof RestockConflictError) {
      return { ok: false, code: "invalid", error: "These items were just returned to stock by someone else. Reload and check the quantities." };
    }
    throw e;
  }
}

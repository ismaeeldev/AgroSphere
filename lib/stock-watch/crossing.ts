import type { Prisma } from "@prisma/client";
import { inngest } from "@/lib/inngest/client";

// Module 12.5 - back-in-stock zero->positive CROSSING detection at the CALLER level (like 12.2's
// lib/orders/low-stock-crossing.ts); never inside lib/stock.ts primitives.
//
// Atomicity: callers capture `before` with lockProductStocks (SELECT .. FOR UPDATE) - the same row
// lock the write then uses - so "was exactly 0" and the write sit under ONE row lock; a concurrent
// decrement/restock waits, `before` can never be stale. Dedupe is NOT left to detection: the notifier
// claims StockWatch rows with a conditional UPDATE (notifiedAt IS NULL), so duplicate signals are harmless.

export const RESTOCK_EVENT = "stock-watch/product.restocked.v1";

/** Product ids whose stock went from exactly 0 to > 0. Run on the SAME tx, after the write. */
export async function detectZeroToPositive(
  tx: Prisma.TransactionClient,
  tenantId: string,
  before: ReadonlyMap<string, number>,
  productIds: readonly string[]
): Promise<string[]> {
  const zero = [...new Set(productIds)].filter((id) => before.get(id) === 0);
  if (zero.length === 0) return [];
  const rows = await tx.product.findMany({ where: { id: { in: zero }, tenantId, stock: { gt: 0 } }, select: { id: true } });
  return rows.map((r) => r.id);
}

/**
 * Fire-and-forget: never throws, never fails the stock write. Delayed 5s because the caller's tx has
 * not committed yet; the consumer re-reads stock (a rolled-back tx notifies nobody) and a periodic
 * sweep is the safety net for a lost event.
 */
export async function signalRestocked(tenantId: string, productIds: readonly string[]): Promise<void> {
  if (productIds.length === 0) return;
  try {
    await inngest.send(
      [...new Set(productIds)].map((productId) => ({ name: RESTOCK_EVENT, data: { tenantId, productId }, ts: Date.now() + 5000 }))
    );
  } catch (err) {
    console.error("[stock-watch] could not signal restock (sweep will catch up)", err);
  }
}

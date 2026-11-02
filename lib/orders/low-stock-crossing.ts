import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { resolveLowStockThreshold } from "@/lib/low-stock";

// Module 12.2 (SRS 3.14.4) - low-stock CROSSING detection.
//
// Lives at the CALLER level on purpose: Module 6.5's transitionOrderStatus (after its decrements /
// restores) and the Restock route call reconcileLowStockCrossings on THEIR OWN transaction. It is
// never called from lib/stock.ts - decrementStock/restoreStock stay side-effect-free primitives.
//
// De-duplication is structural, not timing based: LowStockEvent has a partial UNIQUE index on
// ("productId") WHERE "resolvedAt" IS NULL, so there is at most ONE open event per product. A
// crossing is `previousStock > threshold && stock <= threshold`; an insert that loses a race to a
// concurrent crossing hits ON CONFLICT DO NOTHING and creates nothing. When stock rises back above
// the threshold the open event is resolved, so the NEXT downward crossing creates a fresh event.

export type LowStockSource = "order_confirmed" | "restock" | "order_restored";

export interface ReconcileOptions {
  source: LowStockSource;
  /** Stock BEFORE the mutation, per product id (read under FOR UPDATE by the caller). */
  previousStock?: ReadonlyMap<string, number>;
  /** Only close open events (stock was raised); never create. */
  resolveOnly?: boolean;
}

export interface ReconcileResult {
  created: string[];
  resolved: string[];
}

/** Pure crossing rule: from strictly above the threshold to at-or-below it. */
export function isCrossing(previousStock: number, newStock: number, threshold: number): boolean {
  return previousStock > threshold && newStock <= threshold;
}

/** Locks the product rows (productId order = same order as every stock writer) and returns their stock. */
export async function lockProductStocks(
  tx: Prisma.TransactionClient,
  tenantId: string,
  productIds: readonly string[]
): Promise<Map<string, number>> {
  const ids = [...new Set(productIds)].sort();
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const rows = await tx.$queryRaw<{ id: string; stock: number }[]>`
    SELECT id, stock FROM "Product" WHERE id = ANY(${ids}::text[]) AND "tenantId" = ${tenantId} ORDER BY id FOR UPDATE
  `;
  for (const r of rows) out.set(r.id, Number(r.stock));
  return out;
}

export async function reconcileLowStockCrossings(
  tx: Prisma.TransactionClient,
  tenantId: string,
  productIds: readonly string[],
  opts: ReconcileOptions
): Promise<ReconcileResult> {
  const result: ReconcileResult = { created: [], resolved: [] };
  const ids = [...new Set(productIds)].sort();
  if (ids.length === 0) return result;
  const [products, tenant] = await Promise.all([
    tx.product.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, stock: true, lowStockThreshold: true } }),
    tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultLowStockThreshold: true } }),
  ]);
  const tenantDefault = tenant?.defaultLowStockThreshold ?? 5;
  for (const p of products.sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const threshold = resolveLowStockThreshold(p.lowStockThreshold, tenantDefault);
    if (p.stock > threshold) {
      const closed = await tx.$executeRaw`
        UPDATE "LowStockEvent" SET "resolvedAt" = now() WHERE "productId" = ${p.id} AND "tenantId" = ${tenantId} AND "resolvedAt" IS NULL
      `;
      if (closed > 0) result.resolved.push(p.id);
      continue;
    }
    if (opts.resolveOnly) continue;
    const prev = opts.previousStock?.get(p.id);
    if (prev === undefined || !isCrossing(prev, p.stock, threshold)) continue;
    const inserted = await tx.$executeRaw`
      INSERT INTO "LowStockEvent" ("id", "tenantId", "productId", "stockAtCrossing", "threshold", "source")
      VALUES (${randomUUID()}, ${tenantId}, ${p.id}, ${p.stock}, ${threshold}, ${opts.source})
      ON CONFLICT ("productId") WHERE "resolvedAt" IS NULL DO NOTHING
    `;
    if (inserted > 0) result.created.push(p.id);
  }
  return result;
}

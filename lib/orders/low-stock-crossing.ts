import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { resolveLowStockThreshold } from "@/lib/low-stock";
import { withTenantContext } from "@/lib/auth-db";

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

/**
 * Module 8.4 (B2): runs ancillary bookkeeping (low-stock events, back-in-stock detection) inside its
 * OWN savepoint on the caller's tx. If `fn` throws, only its own writes are rolled back, the error is
 * logged, and `fallback` is returned - so a bookkeeping failure can never abort (and endlessly retry)
 * the payment confirmation / cancellation / refund transaction it rides on.
 */
export async function runBookkeepingIsolated<T>(
  tx: Prisma.TransactionClient,
  label: string,
  fn: () => Promise<T>,
  fallback: T
): Promise<T> {
  await tx.$executeRaw`SAVEPOINT bookkeeping_isolated`;
  try {
    const out = await fn();
    await tx.$executeRaw`RELEASE SAVEPOINT bookkeeping_isolated`;
    return out;
  } catch (err) {
    console.error(`[stock-bookkeeping] ${label} failed (ignored, order flow continues):`, err);
    // If even the rollback fails the tx is unusable: surface the original error.
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT bookkeeping_isolated`;
    await tx.$executeRaw`RELEASE SAVEPOINT bookkeeping_isolated`;
    return fallback;
  }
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

/** Closes open low-stock events for products that left the active catalog (archived/deleted/deactivated). */
export async function resolveOpenLowStockEvents(tx: Prisma.TransactionClient, tenantId: string, productIds: readonly string[]): Promise<number> {
  const ids = [...new Set(productIds)];
  if (ids.length === 0) return 0;
  return tx.$executeRaw`UPDATE "LowStockEvent" SET "resolvedAt" = now() WHERE "tenantId" = ${tenantId} AND "productId" = ANY(${ids}::text[]) AND "resolvedAt" IS NULL`;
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

/**
 * Module 12.6 named export: the count behind the global LowStockBanner (open crossing events,
 * i.e. resolvedAt IS NULL) - same predicate as /api/dashboard/low-stock-alerts, computed with COUNT.
 */
export async function getLowStockCount(tenantId: string): Promise<number> {
  // LIVE from Product (not LowStockEvent): active, non-archived, stock <= COALESCE(threshold, tenant default),
  // the same predicate as isLowStock (lib/low-stock.ts) used by the products list inline flag.
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*)::bigint AS n FROM "Product" p
      WHERE p."tenantId" = ${tenantId} AND p."archivedAt" IS NULL AND p."isActive" = true
        AND p."stock" <= COALESCE(p."lowStockThreshold", (SELECT COALESCE(t."defaultLowStockThreshold", 5) FROM "Tenant" t WHERE t."id" = ${tenantId}))
    `;
    return Number(rows[0]?.n ?? 0);
  });
}

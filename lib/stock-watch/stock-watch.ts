import { randomUUID } from "node:crypto";
import { withTenantContext } from "@/lib/auth-db";
import { requirePlan } from "@/lib/guards/require-plan";
import { VISIBLE_PRODUCT } from "@/lib/storefront/home-catalog";
import { BACK_IN_STOCK_UPGRADE_MESSAGE } from "@/lib/storefront/catalog-copy";

// Module 12.5 (SRS 3.14.8, Standard+) - stock-watch opt-in/cancel. REPLACES 7.3's guest BackInStockRequest.
export const STOCK_WATCH_PER_CUSTOMER_CAP = 50;
export const STOCK_WATCH_PER_PRODUCT_CAP = 5000;
const MAX_ID = 64;

export type StockWatchResult =
  | { ok: true; watching: boolean; alreadyWatching?: boolean }
  | { ok: false; error: "plan_upgrade_required" | "not_available" | "in_stock" | "cap_reached"; message: string };

const unavailable = { ok: false as const, error: "not_available" as const, message: "This product is no longer available." };

export async function requestStockWatch(tenantId: string, customerId: string, productId: unknown): Promise<StockWatchResult> {
  if (!(await requirePlan(tenantId, "standard"))) {
    return { ok: false, error: "plan_upgrade_required", message: BACK_IN_STOCK_UPGRADE_MESSAGE };
  }
  if (typeof productId !== "string" || !productId || productId.length > MAX_ID) return unavailable;
  return withTenantContext(tenantId, async (tx): Promise<StockWatchResult> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"stockwatch:" + customerId}))`;
    const product = await tx.product.findFirst({ where: { id: productId, tenantId, ...VISIBLE_PRODUCT }, select: { stock: true } });
    if (!product) return unavailable;
    if (product.stock > 0) {
      return { ok: false, error: "in_stock", message: "Good news - this product is back in stock. Refresh to order it." };
    }
    const existing = await tx.stockWatch.findUnique({ where: { customerId_productId: { customerId, productId } }, select: { id: true, notifiedAt: true } });
    if (existing && existing.notifiedAt === null) return { ok: true, watching: true, alreadyWatching: true };
    const [mine, forProduct] = await Promise.all([
      tx.stockWatch.count({ where: { tenantId, customerId, notifiedAt: null } }),
      tx.stockWatch.count({ where: { tenantId, productId, notifiedAt: null } }),
    ]);
    if (mine >= STOCK_WATCH_PER_CUSTOMER_CAP) {
      return { ok: false, error: "cap_reached", message: `You can watch up to ${STOCK_WATCH_PER_CUSTOMER_CAP} products. Cancel one to add another.` };
    }
    if (forProduct >= STOCK_WATCH_PER_PRODUCT_CAP) {
      return { ok: false, error: "cap_reached", message: "Too many people are already watching this product." };
    }
    // Fulfilled watch + fresh intent: the ONLY delete-and-recreate case.
    if (existing) await tx.stockWatch.deleteMany({ where: { id: existing.id, notifiedAt: { not: null } } });
    await tx.$executeRaw`
      INSERT INTO "StockWatch" ("id","tenantId","customerId","productId") VALUES (${randomUUID()}, ${tenantId}, ${customerId}, ${productId})
      ON CONFLICT ("customerId","productId") DO NOTHING`;
    return { ok: true, watching: true };
  });
}

export async function cancelStockWatch(tenantId: string, customerId: string, productId: unknown): Promise<StockWatchResult> {
  if (typeof productId !== "string" || !productId || productId.length > MAX_ID) return unavailable;
  await withTenantContext(tenantId, (tx) => tx.stockWatch.deleteMany({ where: { tenantId, customerId, productId } }));
  return { ok: true, watching: false };
}

export async function isWatching(tenantId: string, customerId: string, productId: string): Promise<boolean> {
  const row = await withTenantContext(tenantId, (tx) =>
    tx.stockWatch.findFirst({ where: { tenantId, customerId, productId, notifiedAt: null }, select: { id: true } })
  );
  return row !== null;
}

/** Dashboard indicator: counts for many products in ONE grouped query (no N+1). */
export async function countStockWatchers(tenantId: string, productIds: readonly string[]): Promise<Map<string, number>> {
  const ids = [...new Set(productIds)].slice(0, 500);
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.stockWatch.groupBy({ by: ["productId"], where: { tenantId, productId: { in: ids }, notifiedAt: null }, _count: { _all: true } })
  );
  for (const r of rows) out.set(r.productId, r._count._all);
  return out;
}

/** Token-authorised cancel (no login). */
export async function cancelStockWatchById(tenantId: string, watchId: string): Promise<boolean> {
  const res = await withTenantContext(tenantId, (tx) => tx.stockWatch.deleteMany({ where: { id: watchId, tenantId } }));
  return res.count > 0;
}

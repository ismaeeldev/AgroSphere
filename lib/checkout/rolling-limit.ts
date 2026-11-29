// F-1008: per-customer / per-licence rolling 30-day purchase limit for products that set Product.maxQtyPer30Days.
// Pure decision (findRollingLimitConflicts) + the DB read of what the buyer already ordered (priorQuantities).
import { withTenantContext } from "@/lib/auth-db";

export const ROLLING_LIMIT_DAYS = 30;
/** Orders that never delivered goods do not count against the limit. */
const NOT_COUNTED = ["cancelled", "refunded", "payment_failed"] as const;

export type RollingLimitConflict = { productId: string; name: string; limit: number; already: number; requested: number; remaining: number };

export function findRollingLimitConflicts(
  demand: Map<string, number>,
  products: { id: string; name: string; maxQtyPer30Days: number | null }[],
  prior: Map<string, number>
): RollingLimitConflict[] {
  const out: RollingLimitConflict[] = [];
  for (const p of products) {
    if (p.maxQtyPer30Days == null) continue;
    const requested = demand.get(p.id) ?? 0;
    const already = prior.get(p.id) ?? 0;
    if (requested > 0 && already + requested > p.maxQtyPer30Days) {
      out.push({ productId: p.id, name: p.name, limit: p.maxQtyPer30Days, already, requested, remaining: Math.max(0, p.maxQtyPer30Days - already) });
    }
  }
  return out;
}

export function rollingLimitMessage(c: RollingLimitConflict): string {
  return c.remaining === 0
    ? `${c.name}: you have already bought the limit of ${c.limit} in the last ${ROLLING_LIMIT_DAYS} days.`
    : `${c.name}: limited to ${c.limit} per ${ROLLING_LIMIT_DAYS} days; you have bought ${c.already}, so you can add at most ${c.remaining}.`;
}

/** Units bought in the last 30 days by this customer OR under the same licence reference (counted orders only). */
export async function priorQuantities(tenantId: string, customerId: string, licenceRef: string | null, productIds: string[], now = new Date()): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (productIds.length === 0) return out;
  const since = new Date(now.getTime() - ROLLING_LIMIT_DAYS * 24 * 3600 * 1000);
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.orderItem.groupBy({
      by: ["productId"],
      where: {
        productId: { in: productIds },
        order: {
          tenantId,
          createdAt: { gte: since },
          status: { notIn: [...NOT_COUNTED] },
          OR: [{ customerId }, ...(licenceRef ? [{ applicatorCredentialRef: licenceRef }] : [])],
        },
      },
      _sum: { quantity: true },
    })
  );
  for (const r of rows) out.set(r.productId, r._sum.quantity ?? 0);
  return out;
}

/** Full check for a checkout: loose lines plus bundle constituents. Returns [] when nothing is capped. */
export async function checkRollingLimits(
  tenantId: string,
  customerId: string,
  licenceRef: string | null,
  lines: { productId: string; quantity: number }[],
  bundles: { quantity: number; constituents: { productId: string; quantity: number }[] }[]
): Promise<RollingLimitConflict[]> {
  const demand = new Map<string, number>();
  for (const l of lines) demand.set(l.productId, (demand.get(l.productId) ?? 0) + l.quantity);
  for (const b of bundles) for (const c of b.constituents) demand.set(c.productId, (demand.get(c.productId) ?? 0) + c.quantity * b.quantity);
  const ids = [...demand.keys()];
  if (ids.length === 0) return [];
  const products = await withTenantContext(tenantId, (tx) => tx.product.findMany({ where: { id: { in: ids }, maxQtyPer30Days: { not: null } }, select: { id: true, name: true, maxQtyPer30Days: true } }));
  if (products.length === 0) return [];
  const prior = await priorQuantities(tenantId, customerId, licenceRef, products.map((p) => p.id));
  return findRollingLimitConflicts(demand, products, prior);
}

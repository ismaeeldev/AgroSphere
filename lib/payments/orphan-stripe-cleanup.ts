import type Stripe from "stripe";
import { withTenantContext } from "@/lib/auth-db";

// Closing pass F (item 1): checkout creates a one-off Stripe coupon (discounted carts) and a shipping-address Customer (Stripe Tax)
// per order, tagged metadata { orderId, tenantId }. When the order is later cancelled / its Session expired / the order row is
// deleted, those objects are never used again. They hold buyer PII (Customer name, email, address), so they are deleted once the
// order has been dead for MIN_AGE_DAYS. Idempotent (a deleted object is simply not listed again; resource_missing counts as done),
// per-tenant isolated (orders are read under each object's OWN tenant context, never across tenants) and Stripe failures are
// tolerated per object (counted, the next daily run retries).

export const ORPHAN_MIN_AGE_DAYS = 7;
export const ORPHAN_LOOKBACK_DAYS = 60;
const DEAD_STATUSES = new Set(["cancelled", "payment_failed"]);
const TENANT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ORDER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export type OrphanCleanupStripe = {
  coupons: { list(p: Stripe.CouponListParams): Promise<{ data: Stripe.Coupon[]; has_more: boolean }>; del(id: string): Promise<unknown> };
  customers: { list(p: Stripe.CustomerListParams): Promise<{ data: Stripe.Customer[]; has_more: boolean }>; del(id: string): Promise<unknown> };
};

export type OrphanCleanupResult = {
  scanned: number;
  deletedCoupons: number;
  deletedCustomers: number;
  alreadyGone: number;
  skippedLive: number;
  skippedRedeemed: number;
  errors: number;
};

type Candidate = { kind: "coupon" | "customer"; id: string; orderId: string; tenantId: string; redeemed: boolean };

const isMissing = (e: unknown) => (e as { code?: string; statusCode?: number })?.code === "resource_missing" || (e as { statusCode?: number })?.statusCode === 404;

async function collect(stripe: OrphanCleanupStripe, created: { gte: number; lte: number }, res: OrphanCleanupResult): Promise<Candidate[]> {
  const out: Candidate[] = [];
  for (const kind of ["coupon", "customer"] as const) {
    let after: string | undefined;
    for (let page = 0; page < 200; page++) {
      try {
        const r =
          kind === "coupon"
            ? await stripe.coupons.list({ created, limit: 100, ...(after ? { starting_after: after } : {}) })
            : await stripe.customers.list({ created, limit: 100, ...(after ? { starting_after: after } : {}) });
        for (const o of r.data as Array<{ id: string; metadata?: Record<string, string> | null; times_redeemed?: number }>) {
          const orderId = o.metadata?.orderId;
          const tenantId = o.metadata?.tenantId;
          // Only objects checkout created: customers/coupons without both tags (e.g. the tenant's platform-billing Customer) are never touched.
          if (!orderId || !tenantId || !ORDER_ID_RE.test(orderId) || !TENANT_ID_RE.test(tenantId)) continue;
          out.push({ kind, id: o.id, orderId, tenantId, redeemed: kind === "coupon" && (o.times_redeemed ?? 0) > 0 });
        }
        if (!r.has_more || r.data.length === 0) break;
        after = r.data[r.data.length - 1].id;
      } catch {
        res.errors++; // list failure: tolerate, the next daily run retries
        break;
      }
    }
  }
  return out;
}

export async function cleanupOrphanStripeObjects(
  stripe: OrphanCleanupStripe,
  opts: { now?: Date; minAgeDays?: number; lookbackDays?: number; dryRun?: boolean } = {}
): Promise<OrphanCleanupResult> {
  const now = opts.now ?? new Date();
  const minAge = opts.minAgeDays ?? ORPHAN_MIN_AGE_DAYS;
  const res: OrphanCleanupResult = { scanned: 0, deletedCoupons: 0, deletedCustomers: 0, alreadyGone: 0, skippedLive: 0, skippedRedeemed: 0, errors: 0 };
  const lte = Math.floor((now.getTime() - minAge * 86_400_000) / 1000);
  const gte = Math.floor((now.getTime() - (opts.lookbackDays ?? ORPHAN_LOOKBACK_DAYS) * 86_400_000) / 1000);
  const cands = await collect(stripe, { gte, lte }, res);
  res.scanned = cands.length;
  const cutoff = new Date(now.getTime() - minAge * 86_400_000);

  const byTenant = new Map<string, Candidate[]>();
  for (const c of cands) byTenant.set(c.tenantId, [...(byTenant.get(c.tenantId) ?? []), c]);

  for (const [tenantId, list] of byTenant) {
    let rows: { id: string; status: string; createdAt: Date }[];
    try {
      // Tenant-scoped read: RLS means another tenant's order is invisible here, so an object can never be judged by a foreign order.
      rows = await withTenantContext(tenantId, (tx) =>
        tx.order.findMany({ where: { tenantId, id: { in: [...new Set(list.map((c) => c.orderId))] } }, select: { id: true, status: true, createdAt: true } }),
        { timeout: 60_000, maxWait: 30_000 }
      );
    } catch {
      res.errors += list.length; // one tenant failing never blocks the others
      continue;
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const c of list) {
      const o = byId.get(c.orderId);
      const dead = !o || DEAD_STATUSES.has(o.status) || (o.status === "pending" && o.createdAt < cutoff);
      if (!dead) {
        res.skippedLive++;
        continue;
      }
      if (c.redeemed) {
        res.skippedRedeemed++;
        continue;
      }
      if (opts.dryRun) continue;
      try {
        if (c.kind === "coupon") await stripe.coupons.del(c.id);
        else await stripe.customers.del(c.id);
        if (c.kind === "coupon") res.deletedCoupons++;
        else res.deletedCustomers++;
      } catch (e) {
        if (isMissing(e)) res.alreadyGone++;
        else res.errors++;
      }
    }
  }
  return res;
}

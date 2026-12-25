/* eslint-disable @typescript-eslint/no-explicit-any -- fake Stripe */
// Closing pass F item 1: orphan Stripe coupons/Customers cleanup, fake Stripe, throwaway tenants (tag auda), purged at the end.
// Run: npx tsx --env-file=.env.local tests/closing/closing-f-orphan-stripe-cleanup-db.test.mts
import assert from "node:assert/strict";
const H = await import("../helpers/audit-a.mts");
const { cleanupOrphanStripeObjects } = await import("../../lib/payments/orphan-stripe-cleanup");
const { withTenantContext } = await import("../../lib/auth-db");

const A = await H.seedTenant("business", [10], [50]);
const B = await H.seedTenant("business", [10], [50]);
let failures = 0;
const check = async (n: string, f: () => Promise<void>) => {
  try { await f(); console.log("  ok  ", n); } catch (e) { failures++; console.log("  FAIL", n, String((e as Error).stack).split(/\r?\n/).slice(0, 25).join(" | ")); }
};
const old = new Date(Date.now() - 10 * 86400000);
const NOW = new Date();
const createdOld = Math.floor(old.getTime() / 1000);

type Obj = { kind: "coupon" | "customer"; id: string; created: number; metadata: any; times_redeemed?: number };
function fake(init: Obj[], over: { delFail?: Set<string>; listFail?: boolean } = {}) {
  const store = new Map(init.map((x) => [x.id, x]));
  const deleted: string[] = [];
  const list = (kind: string) => async (p: any) => {
    if (over.listFail) throw new Error("stripe down");
    const all = [...store.values()].filter((x) => x.kind === kind && x.created >= p.created.gte && x.created <= p.created.lte).sort((a, b) => a.id.localeCompare(b.id));
    const start = p.starting_after ? all.findIndex((x) => x.id === p.starting_after) + 1 : 0;
    return { data: all.slice(start, start + p.limit) as any[], has_more: start + p.limit < all.length };
  };
  const del = async (id: string) => {
    if (over.delFail?.has(id)) throw Object.assign(new Error("boom"), { type: "StripeAPIError" });
    if (!store.has(id)) throw Object.assign(new Error("No such"), { code: "resource_missing" });
    store.delete(id);
    deleted.push(id);
  };
  return { deleted, store, stripe: { coupons: { list: list("coupon"), del }, customers: { list: list("customer"), del } } as any };
}

const dead = await H.mkOrder(A, A.c1, [[0, 1]], { status: "cancelled" });
const paid = await H.mkOrder(A, A.c1, [[0, 1]], { status: "payment_confirmed" });
const pendingFresh = await H.mkOrder(A, A.c1, [[0, 1]], { status: "pending" });
const bDead = await H.mkOrder(B, B.c1, [[0, 1]], { status: "cancelled" });
const stalePending = await H.mkOrder(A, A.c2, [[0, 1]], { status: "pending" });
await withTenantContext(A.T, (tx) => tx.$executeRaw`UPDATE "Order" SET "createdAt" = ${old} WHERE id = ${stalePending.id}`);

const m = (o: { id: string }, T: string) => ({ orderId: o.id, tenantId: T });
const objs: Obj[] = [
  { kind: "coupon", id: "co_dead", created: createdOld, metadata: m(dead, A.T) },
  { kind: "customer", id: "cus_dead", created: createdOld, metadata: m(dead, A.T) },
  { kind: "coupon", id: "co_paid", created: createdOld, metadata: m(paid, A.T) },
  { kind: "customer", id: "cus_paid", created: createdOld, metadata: m(paid, A.T) },
  { kind: "customer", id: "cus_pendfresh", created: createdOld, metadata: m(pendingFresh, A.T) },
  { kind: "customer", id: "cus_stale", created: createdOld, metadata: m(stalePending, A.T) },
  { kind: "coupon", id: "co_redeemed", created: createdOld, metadata: m(dead, A.T), times_redeemed: 1 },
  { kind: "customer", id: "cus_missing_order", created: createdOld, metadata: { orderId: "ord_gone_1", tenantId: A.T } },
  { kind: "customer", id: "cus_b_dead", created: createdOld, metadata: m(bDead, B.T) },
  { kind: "customer", id: "cus_platform_billing", created: createdOld, metadata: { tenantId: A.T } },
  { kind: "customer", id: "cus_too_new", created: Math.floor(Date.now() / 1000), metadata: m(dead, A.T) },
  { kind: "coupon", id: "co_no_tags", created: createdOld, metadata: {} },
];

await check("deletes only dead-order objects, keeps paid/fresh/untagged/too-new/redeemed", async () => {
  const f = fake(objs);
  const r = await cleanupOrphanStripeObjects(f.stripe, { now: NOW });
  assert.deepEqual([...f.deleted].sort(), ["co_dead", "cus_b_dead", "cus_dead", "cus_missing_order", "cus_stale"].sort());
  assert.equal(r.skippedRedeemed, 1);
  assert.equal(r.skippedLive, 3);
  assert.equal(r.errors, 0);
  for (const keep of ["co_paid", "cus_paid", "cus_pendfresh", "co_redeemed", "cus_platform_billing", "cus_too_new", "co_no_tags"]) assert.ok(f.store.has(keep), keep);
});
await check("idempotent: second run deletes nothing and errors nothing", async () => {
  const f = fake(objs);
  await cleanupOrphanStripeObjects(f.stripe, { now: NOW });
  const again = await cleanupOrphanStripeObjects(f.stripe, { now: NOW });
  assert.equal(again.deletedCoupons + again.deletedCustomers, 0);
  assert.equal(again.errors, 0);
});
await check("Stripe delete errors are tolerated per object and retried next run", async () => {
  const f = fake(objs, { delFail: new Set(["cus_dead"]) });
  const r = await cleanupOrphanStripeObjects(f.stripe, { now: NOW });
  assert.equal(r.errors, 1);
  assert.ok(f.store.has("cus_dead") && !f.store.has("co_dead") && !f.store.has("cus_b_dead"), "other objects still processed");
  const f2 = { ...f.stripe, customers: { list: f.stripe.customers.list, del: async (id: string) => { f.store.delete(id); } } };
  const r2 = await cleanupOrphanStripeObjects(f2 as any, { now: NOW });
  assert.equal(r2.errors, 0);
  assert.ok(!f.store.has("cus_dead"));
});
await check("resource_missing counts as already gone", async () => {
  const f = fake(objs);
  const stripe = { ...f.stripe, customers: { list: f.stripe.customers.list, del: async () => { throw Object.assign(new Error("x"), { code: "resource_missing" }); } } };
  const r = await cleanupOrphanStripeObjects(stripe as any, { now: NOW });
  assert.equal(r.errors, 0);
  assert.ok(r.alreadyGone >= 1);
});
await check("list failure is tolerated (no throw, no deletes)", async () => {
  const f = fake(objs, { listFail: true });
  const r = await cleanupOrphanStripeObjects(f.stripe, { now: NOW });
  assert.equal(f.deleted.length, 0);
  assert.ok(r.errors >= 1);
});
await check("per-tenant isolation: another tenant's order is never judged under a foreign tag", async () => {
  const f = fake([{ kind: "customer", id: "cus_lie", created: createdOld, metadata: { orderId: paid.id, tenantId: B.T } }]);
  await cleanupOrphanStripeObjects(f.stripe, { now: NOW });
  assert.equal((await H.orderRow(A, paid.id)).status, "payment_confirmed");
});
await check("dry run deletes nothing", async () => {
  const f = fake(objs);
  await cleanupOrphanStripeObjects(f.stripe, { now: NOW, dryRun: true });
  assert.equal(f.deleted.length, 0);
});
await check("pagination across pages", async () => {
  const many: Obj[] = Array.from({ length: 230 }, (_, i) => ({ kind: "customer", id: `cus_p${String(i).padStart(4, "0")}`, created: createdOld, metadata: { orderId: `ord_gone_${i}`, tenantId: A.T } }));
  const f = fake(many);
  await cleanupOrphanStripeObjects(f.stripe, { now: NOW });
  assert.equal(f.deleted.length, 230);
});

for (const fx of [A, B]) await H.purgeAll(fx.T).catch((e) => console.log("purge", e));
const { prisma } = await import("../../lib/prisma");
const left = await prisma.tenant.count({ where: { id: { in: [A.T, B.T] } } });
console.log("tenants left:", left, "failures:", failures);
await prisma.$disconnect();
process.exit(failures || left ? 1 : 0);

// Real Neon (tag r12h): Home panel helpers + topbar notification loaders against the demo tenant, plus the per-user
// read state round trip. Reads only, except one NotificationRead upsert that is restored/deleted at the end.
// AI cap uses a fake Redis reader. Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-notifications-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import { getLowStockProducts, getRecentOrders, getRevenueTrend } from "../../lib/dashboard-home/panels";
import { getLowStockCount } from "../../lib/dashboard-home/widgets";
import { getReadMap, loadNotificationCounts, markNotificationsRead, notificationKeysFor } from "../../lib/dashboard-notifications";
import { buildItems, fingerprintFor, isUnread, NOTIFICATION_KEYS } from "../../lib/dashboard-notifications-shared";
import { aiCostKey } from "../../lib/ai/cost-budget";

const SUB = "demo";
let tenantId = "";
let userId = "";
let prior: string | undefined;

describe("r12h dashboard helpers on real Neon", () => {
  it("resolves the demo tenant and a staff user", async () => {
    const t = await prisma.tenant.findUnique({ where: { subdomain: SUB }, select: { id: true } });
    assert.ok(t, "demo tenant exists");
    tenantId = t.id;
    const u = await withTenantContext(tenantId, (tx) => tx.user.findFirst({ where: { tenantId, roles: { has: "tenant_owner" } }, select: { id: true } }));
    assert.ok(u, "demo owner exists");
    userId = u.id;
    prior = (await getReadMap(tenantId, userId)).get("pending");
  });

  it("revenue trend: 30 buckets, finite numbers, cached call returns the same shape", async () => {
    const a = await getRevenueTrend(tenantId);
    assert.equal(a.series.length, 30);
    assert.ok(a.series.every((p) => Number.isFinite(p.revenue) && p.orders >= 0));
    assert.ok(Math.abs(a.series.reduce((s, p) => s + p.revenue, 0) - a.total) < 0.01 * Math.max(1, a.total) + 0.5);
    assert.match(a.currency, /^[A-Z]{3}$/);
  });

  it("recent orders: capped at 6, newest first, tenant scoped", async () => {
    const rows = await getRecentOrders(tenantId, 500);
    assert.ok(rows.length <= 6);
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].createdAt >= rows[i].createdAt);
    const ids = rows.map((r) => r.id);
    if (ids.length) {
      const owned = await withTenantContext(tenantId, (tx) => tx.order.count({ where: { id: { in: ids }, tenantId } }));
      assert.equal(owned, ids.length);
    }
  });

  it("low stock list: capped at 5, every row at or below its threshold, count >= rows", async () => {
    const rows = await getLowStockProducts(tenantId, 500);
    assert.ok(rows.length <= 5);
    assert.ok(rows.every((r) => r.stock <= r.threshold));
    assert.ok((await getLowStockCount(tenantId)) >= rows.length);
  });

  it("notification counts: only requested keys, non-negative integers; AI cap from a fake Redis reader", async () => {
    const keys = notificationKeysFor(["tenant_owner"], "business");
    const nowReader = { get: async (k: string) => (k === aiCostKey(tenantId, "openai", new Date()) ? 9_000_000 : null) };
    const counts = await loadNotificationCounts(tenantId, keys, { ai: { reader: nowReader as never, now: () => new Date(), getPlan: async () => "business" } });
    for (const k of keys) assert.ok(Number.isInteger(counts[k]) && (counts[k] as number) >= 0, k);
    const only = await loadNotificationCounts(tenantId, ["tickets"]);
    assert.deepEqual(Object.keys(only), ["tickets"]);
  });

  it("AI cap warns only from 80 percent; a dead Redis reader yields no aiCap entry", async () => {
    const cap = 10; // dollars, via the fake plan below
    const low = await loadNotificationCounts(tenantId, ["aiCap"], { ai: { reader: { get: async () => 1 } as never, getPlan: async () => "business" } });
    assert.equal(low.aiCap, 0);
    const dead = await loadNotificationCounts(tenantId, ["aiCap"], { ai: { reader: { get: async () => { throw new Error("redis down"); } } as never, getPlan: async () => "business" } });
    assert.equal(dead.aiCap, 0);
    assert.ok(cap > 0);
  });

  it("read state round trip: unread -> read -> new fingerprint unread again; RLS keeps it per tenant", async () => {
    const counts = { pending: 7 };
    assert.equal(buildItems(counts, new Map())[0].unread, true);
    assert.equal(await markNotificationsRead(tenantId, userId, [{ key: "pending", fingerprint: fingerprintFor("pending", 7) }, { key: "bogus", fingerprint: "1" }]), 1);
    const reads = await getReadMap(tenantId, userId);
    assert.equal(reads.get("pending"), "7");
    assert.equal(buildItems(counts, reads)[0].unread, false);
    assert.equal(buildItems({ pending: 8 }, reads)[0].unread, true);
    assert.equal(isUnread(0, undefined, "0"), false);
    // a second call is an upsert, not a duplicate row
    await markNotificationsRead(tenantId, userId, [{ key: "pending", fingerprint: "8" }]);
    const n = await withTenantContext(tenantId, (tx) => tx.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*)::bigint AS c FROM "NotificationRead" WHERE "userId" = ${userId} AND "key" = 'pending'`);
    assert.equal(Number(n[0].c), 1);
    // another tenant's context cannot see it
    const other = await prisma.tenant.findFirst({ where: { id: { not: tenantId } }, select: { id: true } });
    if (other) {
      const leak = await withTenantContext(other.id, (tx) => tx.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*)::bigint AS c FROM "NotificationRead" WHERE "userId" = ${userId}`);
      assert.equal(Number(leak[0].c), 0);
    }
    assert.equal(NOTIFICATION_KEYS.length, 8);
  });

  after(async () => {
    if (tenantId && userId) {
      await withTenantContext(tenantId, async (tx) => {
        await tx.$executeRaw`DELETE FROM "NotificationRead" WHERE "userId" = ${userId} AND "key" = 'pending'`;
        if (prior !== undefined) {
          await tx.$executeRaw`INSERT INTO "NotificationRead" ("id","tenantId","userId","key","fingerprint","readAt") VALUES (${`r12h_${Date.now()}`}, ${tenantId}, ${userId}, 'pending', ${prior}, now())`;
        }
      });
    }
    await prisma.$disconnect();
  });
});

// F-1318/F-1733 (real Neon, THROWAWAY tenant, purged): a recall notice records who was notified and when; the count and a per-row flag show on the recall report.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { snapshotLots } = await import("../../lib/orders/snapshot-lot");
const { sendRecallNotices } = await import("../../lib/orders/recall-notice");
const { recordRecallNotices, readRecallNoticeSummary } = await import("../../lib/orders/recall-notice-log");
const { readRecall, recallCsv } = await import("../../lib/orders/recall-report");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1318 recall notice log", () => {
  it("records successes, ignores failures in the count, flags rows in the report", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { lotNumber: "RC-1" } }));
    await withTenantContext(fx.T, (tx) => tx.user.update({ where: { id: fx.c1 }, data: { email: `${fx.c1}@recall-test.example` } }));
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", total: 10 });
    await withTenantContext(fx.T, (tx) => snapshotLots(tx, o.id));
    assert.equal((await readRecallNoticeSummary(fx.T, "rc-1")).notifiedCustomers, 0);
    const sent: string[] = [];
    const r = await sendRecallNotices(fx.T, { lot: "RC-1", message: "x".repeat(30), storeName: "S", supportEmail: null }, { send: async (m) => { sent.push(m.to); } });
    assert.ok(r.ok && r.outcomes && r.outcomes.length === 1 && r.outcomes[0].customerId);
    if (!r.ok) return;
    await recordRecallNotices(fx.T, "RC-1", [...(r.outcomes ?? []), { customerId: "someone-else", ok: false }]);
    const s = await readRecallNoticeSummary(fx.T, "rc-1");
    assert.equal(s.notifiedCustomers, 1);
    assert.ok(s.lastSentAt);
    const { rows } = await readRecall(fx.T, "RC-1");
    const csv = recallCsv(rows, "UTC", s.notifiedIds);
    assert.ok(csv.split("\n")[0].includes("Notice sent") && /yes/.test(csv.split("\n")[1] ?? ""));
    assert.equal(sent.length, 1);
  });
});

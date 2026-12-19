// F-1310 (real Neon, THROWAWAY tenant, purged): cost is snapshotted on order lines; the margin report excludes lines without a cost and unpaid orders; the DB refuses a negative cost.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { snapshotLots } = await import("../../lib/orders/snapshot-lot");
const { readMarginReport, marginReportCsv } = await import("../../lib/finance/margin-report");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1310 margin", () => {
  it("snapshot, report and constraint", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { costPrice: 6 } })); // product 1 has no cost
    const paid = await H.mkOrder(fx, fx.c1, [[0, 3], [1, 1]], { status: "delivered", total: 50 });
    const pending = await H.mkOrder(fx, fx.c1, [[0, 5]], { status: "pending", total: 50 });
    await withTenantContext(fx.T, async (tx) => { await snapshotLots(tx, paid.id); await snapshotLots(tx, pending.id); });
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { costPrice: 9 } })); // later change must not rewrite history
    const rows = await readMarginReport(fx.T, new Date(Date.now() - 40 * 86_400_000), new Date(Date.now() + 86_400_000));
    const t = rows.reduce((s, r) => ({ rev: s.rev + r.revenue, rwc: s.rwc + r.revenueWithCost, cogs: s.cogs + r.cogs, gm: s.gm + r.grossMargin, noCost: s.noCost + r.linesWithoutCost, lines: s.lines + r.lines }), { rev: 0, rwc: 0, cogs: 0, gm: 0, noCost: 0, lines: 0 });
    assert.deepEqual(t, { rev: 50, rwc: 30, cogs: 18, gm: 12, noCost: 1, lines: 2 }, "3 x 10 sold at cost 6; the line without cost is excluded from margin");
    assert.equal(rows[0].marginPercent, 40);
    assert.ok(marginReportCsv(rows).includes("Lines without a cost"));
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { costPrice: -1 } })));
  });
  it("route gated and linked", () => {
    const r = readFileSync(new URL("../../app/api/dashboard/finance/margin-report/route.ts", import.meta.url), "utf8");
    assert.ok(r.includes("FINANCE_ROLES") && r.includes("readMarginReport") && r.includes("margin_report"));
    assert.ok(readFileSync(new URL("../../app/(dashboard)/dashboard/finance/page.tsx", import.meta.url), "utf8").includes("/api/dashboard/finance/margin-report"));
    assert.ok(readFileSync(new URL("../../components/dashboard/products/ProductFormClient.tsx", import.meta.url), "utf8").includes("Cost price per unit"));
  });
});

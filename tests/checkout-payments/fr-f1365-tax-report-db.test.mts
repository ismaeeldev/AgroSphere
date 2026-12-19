// F-1365 (real Neon, THROWAWAY tenant, purged): the tax summary sums net, tax, gross, refunds and pro-rata refunded tax per month/currency over paid orders only.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { readTaxReport, taxReportCsv } = await import("../../lib/finance/tax-report");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1365 tax report", () => {
  it("totals per month; unpaid orders excluded; refunded tax pro rata", async () => {
    const a = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", total: 120 });
    const b = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "refunded", total: 60 });
    const c = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending", total: 999 });
    await withTenantContext(fx.T, async (tx) => {
      await tx.$executeRaw`UPDATE "Order" SET tax = 20 WHERE id = ${a.id}`;
      await tx.$executeRaw`UPDATE "Order" SET tax = 10, "refundedAmount" = 30 WHERE id = ${b.id}`;
      await tx.$executeRaw`UPDATE "Order" SET tax = 99 WHERE id = ${c.id}`;
    });
    const rows = await readTaxReport(fx.T, new Date(Date.now() - 40 * 86_400_000), new Date(Date.now() + 86_400_000));
    const tot = rows.reduce((s, r) => ({ orders: s.orders + r.orders, tax: s.tax + r.tax, gross: s.gross + r.gross, net: s.net + r.net, rt: s.rt + r.refundedTax }), { orders: 0, tax: 0, gross: 0, net: 0, rt: 0 });
    assert.deepEqual(tot, { orders: 2, tax: 30, gross: 180, net: 150, rt: 5 });
    assert.ok(taxReportCsv(rows).includes("Tax payable (collected - refunded)"));
  });
  it("route is finance-gated and linked", () => {
    const r = readFileSync(new URL("../../app/api/dashboard/finance/tax-report/route.ts", import.meta.url), "utf8");
    assert.ok(r.includes("FINANCE_ROLES") && r.includes("writeTenantAudit") && r.includes("no-store"));
    assert.ok(readFileSync(new URL("../../app/(dashboard)/dashboard/finance/page.tsx", import.meta.url), "utf8").includes("/api/dashboard/finance/tax-report"));
  });
});

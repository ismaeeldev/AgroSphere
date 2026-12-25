// F-1730 / F-1000 / F-1732 (real Neon, THROWAWAY tenant, purged): CSV registration columns; lot, best-before and registration number are
// snapshotted on order lines (incl. a bundle constituent line) and printed as invoice/packing-slip detail.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { snapshotLots } = await import("../../lib/orders/snapshot-lot");
const { lineTraceDetail } = await import("../../lib/orders/line-trace-detail");
const { prepareRow, finalizeInput } = await import("../../lib/product-import/row-validate");
const { TEMPLATE_COLUMNS } = await import("../../lib/product-import/constants");
const { templateCsv } = await import("../../lib/product-import/csv-out");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const rec = (o: Record<string, string>) => Object.fromEntries(TEMPLATE_COLUMNS.map((c) => [c, o[c] ?? ""])) as Record<(typeof TEMPLATE_COLUMNS)[number], string>;
const ctx = { categoryByName: new Map([["pesticides", "cat1"]]), categoryIds: new Set(["cat1"]), defaultCurrency: "USD" };
describe("F-1730 CSV columns", () => {
  it("template has the new columns and rows carry them through", () => {
    for (const c of ["registrationNumber", "registrationCountry", "activeIngredient", "formulation"]) assert.ok(templateCsv().split("\n")[0].includes(c));
    const p = prepareRow(rec({ name: "Neem", description: "word ".repeat(25), price: "5", category: "Pesticides", stock: "3", imageUrls: "https://x.test/a.jpg", registrationNumber: " REG-77 ", registrationCountry: "KE", activeIngredient: "Azadirachtin", formulation: "EC" }), ctx);
    assert.equal(p.draft.registrationNumber, "REG-77");
    assert.equal(p.draft.formulation, "EC");
  });
  it("a new restricted-use row without a registration number is refused", () => {
    const base = { name: "Zap", description: "word ".repeat(25), price: "5", category: "Pesticides", stock: "3", imageUrls: "https://x.test/a.jpg", regulatoryClass: "restricted_use", labelDocumentUrl: "https://x.test/l.pdf" };
    const p = prepareRow(rec(base), ctx);
    assert.throws(() => finalizeInput(p, ["https://x.test/a.jpg"], "https://x.test/l.pdf"), /registration/i);
    const ok = prepareRow(rec({ ...base, registrationNumber: "R1", registrationCountry: "KE" }), ctx);
    assert.doesNotThrow(() => finalizeInput(ok, ["https://x.test/a.jpg"], "https://x.test/l.pdf"));
  });
});
describe("F-1000/F-1732 order line snapshots", () => {
  it("lot, expiry and registration are frozen on the line and printed as detail", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { lotNumber: "L-5", stockExpiryDate: new Date("2030-06-30"), registrationNumber: "REG-1" } }));
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", total: 10 });
    await withTenantContext(fx.T, (tx) => snapshotLots(tx, o.id));
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { lotNumber: "L-6", stockExpiryDate: new Date("2031-01-01"), registrationNumber: "REG-2" } }));
    const item = await withTenantContext(fx.T, (tx) => tx.orderItem.findFirstOrThrow({ where: { orderId: o.id } }));
    assert.equal(item.lotNumber, "L-5");
    assert.equal(item.registrationNumber, "REG-1");
    assert.equal(item.lotExpiryDate?.toISOString().slice(0, 10), "2030-06-30");
    assert.equal(lineTraceDetail(item), "Lot: L-5  |  Best before: 2030-06-30  |  Reg. No.: REG-1");
    assert.equal(lineTraceDetail({}), null);
  });
});

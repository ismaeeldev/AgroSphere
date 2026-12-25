// F-2115 (real Neon, THROWAWAY tenant, purged): deleting a scoped item removes its id from discount scopes and switches off a discount whose scope becomes empty.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { removeIdFromDiscountScopes } = await import("../../lib/discounts/scope-cleanup");
const fx = await H.seedTenant("standard", [10], [5]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-2115 discount scope cleanup", () => {
  it("removes the id; empties switch the code off; others stay", async () => {
    const mk = (code: string, scopeIds: string[], scope: "categories" | "store_wide") =>
      withTenantContext(fx.T, (tx) => tx.discount.create({ data: { tenantId: fx.T, code, type: "percentage", value: 10, scope, scopeIds, isActive: true } as never, select: { id: true } }));
    const only = await mk("F2115ONLY", ["gone"], "categories");
    const both = await mk("F2115BOTH", ["gone", "kept"], "categories");
    const wide = await mk("F2115WIDE", [], "store_wide");
    const hit = await withTenantContext(fx.T, (tx) => removeIdFromDiscountScopes(tx, fx.T, "gone"));
    assert.deepEqual(hit.sort(), [only.id, both.id].sort());
    const rows = await withTenantContext(fx.T, (tx) => tx.discount.findMany({ where: { id: { in: [only.id, both.id, wide.id] } }, select: { id: true, scopeIds: true, isActive: true } }));
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.deepEqual(by[only.id].scopeIds, []);
    assert.equal(by[only.id].isActive, false);
    assert.deepEqual(by[both.id].scopeIds, ["kept"]);
    assert.equal(by[both.id].isActive, true);
    assert.equal(by[wide.id].isActive, true);
  });
});

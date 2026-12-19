// F-2150 / F-2151 / F-2154 / F-2156 / F-2158 / F-2160 (real Neon, THROWAWAY tenant, purged): catalog search, filters and sort.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { getCatalogPage, parseCatalogQuery, searchTerms, normalisePriceInput, fuzzyScore } = await import("../../lib/storefront/catalog");
const fx = await H.seedTenant("standard", [10, 12, 14, 16], [5, 5, 5, 5]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const q = (o: Record<string, string>) => parseCatalogQuery(o);
describe("catalog search, filters, sort", () => {
  it("setup names", async () => {
    await withTenantContext(fx.T, async (tx) => {
      const names = ["Glyphosate 41% SL", "NPK_20 feed", "Neem Oil", "Restricted spray"];
      for (let i = 0; i < 4; i++) await tx.product.update({ where: { id: fx.products[i].id }, data: { name: names[i], description: "plain text description", ...(i === 3 ? { regulatoryClass: "restricted_use", approvedLabelUrl: null } : {}) } });
    });
  });
  it("F-2150: percent and underscore are literal and list and count agree", async () => {
    const pct = await getCatalogPage(fx.T, q({ q: "41%" }));
    assert.deepEqual(pct.products.map((p) => p.name), ["Glyphosate 41% SL"]);
    assert.equal(pct.total, 1);
    const us = await getCatalogPage(fx.T, q({ q: "NPK_20" }));
    assert.deepEqual(us.products.map((p) => p.name), ["NPK_20 feed"]);
    assert.equal(us.total, 1);
  });
  it("F-2151: filler words do not break an exact search", async () => {
    assert.deepEqual(searchTerms("neem for aphids on the plot"), ["neem", "aphids", "plot"]);
    const r = await getCatalogPage(fx.T, q({ q: "neem for oil" }));
    assert.equal(r.products[0]?.name, "Neem Oil");
    assert.equal(r.fuzzy, false);
  });
  it("F-2154: non-Latin names have a similarity score", () => {
    assert.ok(fuzzyScore("نیم کا تیل", "نیم کا تیل") >= 0.99);
    assert.ok(fuzzyScore("نیم کا تل", "نیم کا تیل") > 0.3);
  });
  it("F-2156: default sort is newest first", async () => {
    const r = await getCatalogPage(fx.T, q({}));
    // F-2182: "Restricted spray" has no label, so it is no longer listed; the newest listed product leads.
    assert.equal(r.products[0].name, "Neem Oil", "the newest listed product leads");
  });
  it("F-2158: in-stock filter excludes a restricted product without a label", async () => {
    const r = await getCatalogPage(fx.T, q({ stock: "1" }));
    assert.ok(!r.products.some((p) => p.name === "Restricted spray"));
    assert.equal(r.products.length, 3);
    assert.equal(r.facets.inStockCount, 3);
  });
  it("F-2160: pasted price formats apply", () => {
    assert.equal(parseCatalogQuery({ min: "1,500" }).minPrice, 1500);
    assert.equal(parseCatalogQuery({ min: "12,50" }).minPrice, 12.5);
    assert.equal(parseCatalogQuery({ max: "500.559" }).maxPrice, 500.56);
    assert.equal(parseCatalogQuery({ min: "1e3" }).minPrice, null);
    assert.equal(normalisePriceInput("abc"), null);
  });
});

// SF1 catalog on real Neon with a THROWAWAY demo-like tenant (tag sf1x), purged afterwards.
// Run: npx tsx --env-file=.env.local tests/storefront/sf1-catalog-db.test.mts
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const { parseCatalogQuery, getCatalogPage, isCatalogFilterActive, fuzzyScore, trigramSimilarity } = await import("../../lib/storefront/catalog");

const sub = `sf1x-${Date.now().toString(36)}`;
let pass = 0;
const ok = (n: string) => { pass++; console.log("ok  " + n); };

// --- pure parsing ---
{
  const q = parseCatalogQuery({});
  assert.deepEqual([q.page, q.q, q.categoryId, q.sort, q.inStock, q.minPrice, q.maxPrice], [1, "", null, "new", false, null, null]);
  ok("defaults");
  const bad = parseCatalogQuery({ page: "-3", sort: "drop table", stock: "yes", min: "abc", max: "1e9", q: "a\u0000b" });
  assert.deepEqual([bad.page, bad.sort, bad.inStock, bad.minPrice, bad.maxPrice, bad.q], [1, "new", false, null, null, "ab"]);
  ok("garbage is tolerated");
  const sw = parseCatalogQuery({ min: "50", max: "10", sort: "price_desc", stock: "1" });
  assert.deepEqual([sw.minPrice, sw.maxPrice, sw.sort, sw.inStock], [10, 50, "price_desc", true]);
  ok("min/max swapped, sort + stock parsed");
  assert.equal(isCatalogFilterActive({ q: "", categoryId: null, inStock: false, minPrice: null, maxPrice: 5 }), true);
  assert.equal(isCatalogFilterActive({ q: "", categoryId: null }), false);
  ok("filter-active covers price and stock");
  assert.ok(trigramSimilarity("neem", "neem") === 1);
  assert.ok(fuzzyScore("fungiced", "Fungicide Pro") > 0.3);
  assert.ok(fuzzyScore("zzzzzz", "Fungicide Pro") < 0.3);
  ok("trigram similarity tolerates typos");
}

try {
  const { tenantId: T } = await provisionDemoTenant({ subdomain: sub, trigger: "test" });
  const base = parseCatalogQuery({});
  const all = await getCatalogPage(T, base);
  assert.ok(all.total > 0, "demo seed has products");
  assert.equal(Object.values(all.facets.categoryCounts).reduce((a, b) => a + b, 0), all.total);
  ok("facet category counts add up to the total");

  // ordering: walk every page for each sort; no duplicates, no gaps, price monotonic
  for (const sort of ["new", "price_asc", "price_desc", "name"] as const) {
    const ids: string[] = [];
    const prices: number[] = [];
    const names: string[] = [];
    for (let page = 1; page <= all.totalPages; page++) {
      const r = await getCatalogPage(T, { ...base, sort, page });
      for (const p of r.products) { ids.push(p.id); prices.push(Number(p.priceLabel.replace(/[^0-9.]/g, ""))); names.push(p.name); }
    }
    assert.equal(ids.length, all.total, `${sort}: every product once`);
    assert.equal(new Set(ids).size, ids.length, `${sort}: no duplicates across pages`);
    if (sort === "price_asc") assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
    if (sort === "price_desc") assert.deepEqual(prices, [...prices].sort((a, b) => b - a));

  }
  ok("all sorts are total orders across pages");

  const inStock = await getCatalogPage(T, { ...base, inStock: true });
  assert.ok(inStock.products.every((p) => p.stock > 0));
  assert.equal(inStock.total, all.facets.inStockCount);
  ok("in-stock filter matches the facet");

  const lo = all.facets.priceMin ?? 0;
  const hi = all.facets.priceMax ?? 0;
  const mid = Math.floor((lo + hi) / 2);
  const ranged = await getCatalogPage(T, { ...base, minPrice: lo, maxPrice: mid });
  assert.ok(ranged.total <= all.total);
  const none = await getCatalogPage(T, { ...base, minPrice: hi + 1000 });
  assert.equal(none.total, 0);
  ok("price range filters");

  const first = all.products[0]!.name;
  const typo = first.length > 4 ? first.slice(0, 2) + first.slice(3) : first;
  const fz = await getCatalogPage(T, { ...base, q: typo });
  assert.ok(fz.total >= 1, "typo query still finds something (exact or fuzzy)");
  const junk = await getCatalogPage(T, { ...base, q: "qqqqqqqqqq" });
  assert.equal(junk.total, 0);
  assert.equal(junk.fuzzy, false);
  ok("typo tolerance and no false positives");
} finally {
  await deleteThrowawayDemoTenant(sub).catch((e) => console.error("cleanup failed", String(e).slice(0, 300)));
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: "sf1x" } } });
  console.log("leftover sf1x tenants:", left);
  await prisma.$disconnect();
  if (left !== 0) process.exitCode = 1;
}
console.log(`${pass} checks passed`);

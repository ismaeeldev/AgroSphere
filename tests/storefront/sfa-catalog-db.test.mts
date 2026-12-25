// SF-A catalog on real Neon with a THROWAWAY demo-like tenant (tag sfax), purged afterwards.
// Run: npx tsx --env-file=.env.local tests/storefront/sfa-catalog-db.test.mts
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const { parseCatalogQuery, getCatalogPage, getStorefrontProduct, getCompareSnapshot } = await import("../../lib/storefront/catalog");
const { getHomeCatalog } = await import("../../lib/storefront/home-catalog");

const sub = `sfax-${Date.now().toString(36)}`;
let pass = 0;
const ok = (n: string) => { pass++; console.log("ok  " + n); };

try {
  const { tenantId: T } = await provisionDemoTenant({ subdomain: sub, trigger: "test" });
  const base = parseCatalogQuery({});
  const all = await getCatalogPage(T, base);
  const pages = await Promise.all(Array.from({ length: all.totalPages }, (_, i) => getCatalogPage(T, { ...base, page: i + 1 })));
  const products = pages.flatMap((p) => p.products);

  // SF-A-01: a rating is only ever shown with real reviews behind it
  assert.ok(products.every((p) => (p.rating === null) === (p.reviewCount === 0)), "rating iff reviewCount > 0");
  assert.ok(products.filter((p) => p.rating !== null).length < products.length, "unreviewed products show no rating");
  const home = await getHomeCatalog(T);
  assert.ok(home.products.every((p) => p.rating === null || products.find((x) => x.id === p.id)?.rating !== null));
  ok("SF-A-01 seeded ratings without reviews are hidden (catalog + home)");

  // SF-A-05: multi-word, reordered, SKU and category search
  const reorder = await getCatalogPage(T, { ...base, q: "oil neem" });
  assert.ok(reorder.products.some((p) => /neem/i.test(p.name)) && !reorder.fuzzy);
  const bySku = await getCatalogPage(T, { ...base, q: "DEMO-FUN-101" });
  assert.equal(bySku.total, 1);
  const byCat = await getCatalogPage(T, { ...base, q: "herbicides" });
  assert.ok(byCat.total >= 3 && byCat.products.every((p) => p.categoryName === "Herbicides"));
  const pct = await getCatalogPage(T, { ...base, q: "%" });
  assert.ok(pct.products.every((p) => (p.name + p.description).includes("%")), "% is literal, not a wildcard");
  ok("SF-A-05 token / SKU / category search, literal %");

  // PDP detail exposes label + credential flag
  const d = await getStorefrontProduct(T, products[0]!.id);
  assert.ok(d && typeof d.requiresApplicatorCredential === "boolean");
  ok("detail carries regulatory fields");

  // compare snapshot: tenant scoped, hidden ids absent
  const snap = await getCompareSnapshot(T, [products[0]!.id, products[1]!.id, "nope", "x".repeat(100)]);
  assert.equal(snap.length, 2);
  const other = await getCompareSnapshot("someone-else", [products[0]!.id]);
  assert.equal(other.length, 0);
  ok("compare snapshot is tenant scoped");
} finally {
  await deleteThrowawayDemoTenant(sub).catch((e) => console.error("cleanup failed", String(e).slice(0, 300)));
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: "sfax" } } });
  console.log("leftover sfax tenants:", left);
  await prisma.$disconnect();
  if (left !== 0) process.exitCode = 1;
}
console.log(`${pass} checks passed`);

import test from "node:test";
import assert from "node:assert/strict";
import { productSlug, productSegment, productIdFromSegment, productPath } from "../../lib/product-slug.ts";
import { tenantSitemap } from "../../lib/seo/robots-sitemap.ts";

test("F-1021 slug round trip, rename-safe, old id URL resolves", () => {
  const id = "clx9abc123def456ghi789jkl";
  assert.equal(productSlug("Urea 46% Fertiliser (50 kg)"), "urea-46-fertiliser-50-kg");
  assert.equal(productSegment(id, "Café Mix"), `cafe-mix-${id}`);
  assert.equal(productIdFromSegment(`cafe-mix-${id}`), id);
  assert.equal(productIdFromSegment(`old-name-${id}`), id); // renamed: old slug still resolves
  assert.equal(productIdFromSegment(id), id); // old bare-id URL
  assert.equal(productSegment(id, "!!!"), id);
  assert.equal(productPath(id, "A B"), `/products/a-b-${id}`);
});
test("seeded demo product ids contain hyphens: every address shape still resolves to the full id (was a 404 for 18 of 49 demo products)", () => {
  for (const id of ["dm_demo_prd_DEMO-HRB-103", "dm_demo_prd_DEMO-INS-101", "dm_demo_prd_DEMO-ORG-104"]) {
    assert.equal(productIdFromSegment(id), id, "bare id");
    const seg = productSegment(id, "PreEmerge Shield (50 kg)");
    assert.equal(seg, `preemerge-shield-50-kg-${id}`);
    assert.equal(productIdFromSegment(seg), id, "canonical readable address");
    assert.equal(productIdFromSegment(`old-name-${id}`), id, "renamed product, old slug");
    assert.equal(productIdFromSegment(encodeURIComponent(seg)), id, "percent-encoded address");
  }
  // a name containing "dm" can never be mistaken for the id marker (a slug has no underscore), and ordinary cuid ids are unchanged
  assert.equal(productIdFromSegment("dm-dosing-pump-clx9abc123def456ghi789jkl"), "clx9abc123def456ghi789jkl");
  assert.equal(productIdFromSegment("dm"), "dm");
});
test("F-1021 sitemap lists canonical readable urls", () => {
  const e = tenantSitemap({ origin: "https://t", disabledPages: [], products: [{ id: "abc1", name: "Seed Pack" }], caseStudies: [] });
  assert.ok(e.some((x) => x.url === "https://t/products/seed-pack-abc1"));
});

// F-2145: each active bundle detail page is in the tenant sitemap for Standard and Business, and never for Startup (no bundles there).
import { test } from "node:test";
import assert from "node:assert/strict";
import { tenantSitemap } from "../../lib/seo/robots-sitemap";

const origin = "https://shop.example.test";
const base = { origin, disabledPages: [], products: [], caseStudies: [], bundles: [{ id: "b1" }, { id: "b2" }] };

test("active bundles are listed under /bundles/{id} on Standard and Business", () => {
  for (const plan of ["standard", "business"]) {
    const urls = tenantSitemap({ ...base, plan }).map((e) => e.url);
    assert.ok(urls.includes(`${origin}/bundles/b1`), plan);
    assert.ok(urls.includes(`${origin}/bundles/b2`), plan);
  }
});

test("Startup and a switched-off bundles page list no bundle URLs", () => {
  assert.ok(!tenantSitemap({ ...base, plan: "startup" }).some((e) => e.url.includes("/bundles/")));
  assert.ok(!tenantSitemap({ ...base, plan: "standard", disabledPages: ["bundles"] }).some((e) => e.url.includes("/bundles")));
});

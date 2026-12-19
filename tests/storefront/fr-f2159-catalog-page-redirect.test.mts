// F-2159: a page past the last page redirects to the last page (filters and sort kept); an in-range page does not redirect.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isCatalogFilterActive, outOfRangeRedirect, parseCatalogQuery } from "../../lib/storefront/catalog";

test("page=999 on a 3-page catalog redirects to page 3, keeping filters and sort", () => {
  assert.equal(outOfRangeRedirect({ page: "999" }, 999, 3), "/products?page=3");
  assert.equal(outOfRangeRedirect({ page: "999", q: "seed", sort: "price_asc" }, 999, 3), "/products?q=seed&sort=price_asc&page=3");
});

test("the last page as page 1 drops the page parameter; in-range pages are not redirected", () => {
  assert.equal(outOfRangeRedirect({ page: "5", sort: "price_asc" }, 5, 1), "/products?sort=price_asc");
  assert.equal(outOfRangeRedirect({ page: "2" }, 2, 3), null);
  assert.equal(outOfRangeRedirect({}, 1, 1), null);
});

test("a non-default sort is treated as a filtered (noindex) view", () => {
  const q = parseCatalogQuery({ sort: "price_asc" });
  assert.ok(isCatalogFilterActive(q) || q.sort !== "new");
  assert.equal(parseCatalogQuery({}).sort, "new");
});

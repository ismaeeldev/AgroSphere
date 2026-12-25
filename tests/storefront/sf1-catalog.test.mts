// SF1 catalog: sort + in-stock URL contract. Run: npx tsx tests/storefront/sf1-catalog.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCatalogHref } from "../../lib/storefront/catalog-url";

describe("SF1 catalog URL contract", () => {
  it("omits defaults", () => assert.equal(buildCatalogHref({ q: "", category: null, page: 1, sort: "new", inStock: false }), "/products"));
  it("encodes sort and stock", () => {
    const h = buildCatalogHref({ q: "neem", category: "c1", page: 2, sort: "price_asc", inStock: true });
    const sp = new URL(h, "http://x").searchParams;
    assert.deepEqual([sp.get("q"), sp.get("category"), sp.get("sort"), sp.get("stock"), sp.get("page")], ["neem", "c1", "price_asc", "1", "2"]);
  });
});

import { existsSync, readFileSync } from "node:fs";
describe("SF1 real 404 structure", () => {
  it("no loading.tsx at the storefront root (it turns every 404 into a soft 200)", () => {
    assert.equal(existsSync("app/(storefront)/loading.tsx"), false);
    // SF-C: Home deliberately has no loading.tsx (hero must be in the first HTML so it renders without JavaScript); it lives in a (home) group so this cannot affect 404s.
    assert.equal(existsSync("app/(storefront)/(home)/loading.tsx"), false);
  });
  it("detail routes with their own loading.tsx check existence in a layout", () => {
    for (const d of ["products", "bundles", "case-studies", "field-officers"]) {
      assert.match(readFileSync(`app/(storefront)/${d}/[id]/layout.tsx`, "utf8"), /notFound\(\)/, d);
    }
  });
  it("list pages live in (list) groups so their loading.tsx does not wrap the detail routes", () => {
    for (const d of ["products", "bundles", "case-studies"]) {
      assert.equal(existsSync(`app/(storefront)/${d}/loading.tsx`), false, d);
      assert.equal(existsSync(`app/(storefront)/${d}/(list)/page.tsx`), true, d);
    }
  });
});

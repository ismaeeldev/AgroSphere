// SF-A regression tests (pure + static, no DB). Run: npx tsx tests/storefront/sfa-catalog.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildProductJsonLd, ldScriptJson } from "../../lib/seo/product-jsonld";
import { tenantSitemap } from "../../lib/seo/robots-sitemap";
import { liveRating, pickRelated, searchTerms } from "../../lib/storefront/catalog";

const src = (p: string) => readFileSync(p, "utf8");
const prod = { id: "p1", name: "Neem </script> Oil", description: "d", images: ["/images/a.png", "https://x.test/b.jpg"], sku: "S1", categoryId: "c1", categoryName: "Organic", priceValue: "12.5", currency: "USD", stock: 3, purchasable: true };

describe("SF-A-01 ratings are only shown when real reviews back them", () => {
  it("liveRating hides seeded values without reviews", () => {
    assert.equal(liveRating({ toString: () => "4.80" }, 0), null);
    assert.equal(liveRating(null, 5), null);
    assert.equal(liveRating({ toString: () => "4.80" }, 2), "4.8");
  });
  it("catalog and home selects count visible reviews", () => {
    assert.match(src("lib/storefront/catalog.ts"), /_count: \{ select: \{ reviews: \{ where: \{ hiddenAt: null \}/);
    assert.match(src("lib/storefront/home-catalog.ts"), /_count\.reviews <= 0/);
  });
});

describe("SF-A-02 pagination does not swap the grid for a skeleton", () => {
  const c = src("app/(storefront)/products/(list)/CatalogClient.tsx");
  it("no AnimatePresence swap, pagination stays mounted while pending", () => {
    assert.doesNotMatch(c, /AnimatePresence/);
    assert.doesNotMatch(c, /totalPages > 1 && !isPending/);
    assert.match(c, /aria-busy=\{isPending\}/);
  });
});

describe("SF-A-03 structured data", () => {
  const [p, crumbs] = buildProductJsonLd({ origin: "https://shop.example.com", storeName: "Shop", product: prod, reviews: { count: 0, average: null, items: [] } }) as Record<string, any>[];
  it("absolute urls everywhere", () => {
    assert.equal(p.offers.url, "https://shop.example.com/products/neem-script-oil-p1" /* F-1021: canonical slug-id URL */);
    assert.deepEqual(p.image, ["https://shop.example.com/images/a.png", "https://x.test/b.jpg"]);
    for (const it of crumbs.itemListElement) assert.match(it.item, /^https:\/\/shop\.example\.com\//);
    assert.equal(crumbs.itemListElement.length, 4);
  });
  it("no aggregateRating without reviews; present with them", () => {
    assert.equal(p.aggregateRating, undefined);
    const [q] = buildProductJsonLd({ origin: "https://s", product: prod, reviews: { count: 1, average: 4, items: [{ rating: 4, body: "ok", author: "A B.", createdAt: "2026-01-02T00:00:00Z" }] } }) as Record<string, any>[];
    assert.equal(q.aggregateRating.reviewCount, 1);
    assert.equal(q.review[0].datePublished, "2026-01-02");
  });
  it("availability follows stock and purchasability", () => {
    const av = (o: Partial<typeof prod>) => (buildProductJsonLd({ origin: "https://s", product: { ...prod, ...o }, reviews: { count: 0, average: null, items: [] } })[0] as any).offers.availability;
    assert.match(av({}), /InStock/);
    assert.match(av({ stock: 0 }), /OutOfStock/);
    assert.match(av({ purchasable: false }), /OutOfStock/);
  });
  it("script payload cannot close the script block", () => {
    assert.ok(!ldScriptJson(p).includes("</script>"));
  });
});

describe("SF-A-04 private pages are noindex, public policy pages are in the sitemap", () => {
  it("cart, profile, login, signup carry robots noindex", () => {
    for (const f of ["cart/page.tsx", "profile/layout.tsx", "login/layout.tsx", "signup/layout.tsx"]) assert.match(src(`app/(storefront)/${f}`), /index: false/, f);
  });
  it("sitemap lists /returns and /bundles (not for Startup)", () => {
    const urls = (plan: string) => tenantSitemap({ origin: "https://t", disabledPages: [], products: [], caseStudies: [], plan }).map((e) => e.url);
    assert.ok(urls("standard").includes("https://t/returns"));
    assert.ok(urls("standard").includes("https://t/bundles"));
    assert.ok(!urls("startup").includes("https://t/bundles"));
  });
});

describe("SF-A-05 search + related", () => {
  it("terms split on whitespace and are capped", () => {
    assert.deepEqual(searchTerms("  oil   neem "), ["oil", "neem"]);
    assert.equal(searchTerms("a b c d e f g h").length, 6);
  });
  it("related puts in-stock first", () => {
    const r = pickRelated([{ stock: 0, n: 1 }, { stock: 5, n: 2 }, { stock: 0, n: 3 }, { stock: 1, n: 4 }], 3);
    assert.deepEqual(r.map((x) => x.n), [2, 4, 1]);
  });
});

describe("SF-A-08 result changes replace the grid and reserve its height", () => {
  const c = src("app/(storefront)/products/(list)/CatalogClient.tsx");
  it("grid is keyed by the result set and keeps a min-height floor", () => {
    assert.match(c, /key=\{products\.map\(\(p\) => p\.id\)\.join/);
    assert.match(c, /style\.minHeight/);
    assert.doesNotMatch(c, /h-1\/2 w-1\/2/);
  });
});

describe("SF-A-09 decorative blobs do not move with page height", () => {
  it("no percentage-of-height offsets or sizes on the catalog background blobs", () => {
    const c = src("app/(storefront)/products/(list)/CatalogClient.tsx");
    const blobs = c.split("\n").filter((l) => l.includes("pointer-events-none absolute -") && l.includes("blur-3xl") && l.includes("rounded-full bg-"));
    assert.ok(blobs.length >= 2);
    for (const l of blobs) assert.doesNotMatch(l, /(top|bottom)-\[\d+%\]|\bh-\[\d+%\]|\bh-1\/2/);
  });
});

describe("SF-A-10..13 final-round a11y/perf fixes", () => {
  const c = src("app/(storefront)/products/(list)/CatalogClient.tsx");
  it("pagination keeps keyboard focus while a page loads (aria-disabled, not disabled)", () => {
    assert.doesNotMatch(c, /disabled=\{page === (1|totalPages) \|\| isPending\}/);
    assert.match(c, /aria-disabled=\{page === 1 \|\| isPending/);
  });
  it("catalog controls are at least 44px tall", () => {
    assert.doesNotMatch(c, /\bh-10\b/);
    assert.doesNotMatch(c, /\bw-10 h-1[01]\b/);
  });
  it("chip counts use full-strength muted text (WCAG AA)", () => {
    assert.doesNotMatch(c, /muted-foreground\/70/);
  });
  it("first-row cards load eagerly with high priority", () => {
    assert.match(c, /priority=\{index < 4\}/);
    assert.match(src("components/storefront/catalog/ProductCard.tsx"), /fetchPriority=\{priority \? "high"/);
  });
});

describe("SF-A-14 equal card heights keep pagination still", () => {
  it("description reserves two lines", () => assert.match(src("components/storefront/catalog/ProductCard.tsx"), /line-clamp-2 min-h-10/));
});

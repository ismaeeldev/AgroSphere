// SF-C regressions: not-found SEO, store-name policy, per-tenant manifest. Run: npx tsx --env-file=.env.local tests/storefront/sfc-storefront-gaps.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { notFoundMetadata } from "../../lib/storefront/not-found-metadata";
import { buildPlatformManifest, buildStorefrontManifest } from "../../lib/storefront/manifest";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const cl = (t: string) => `https://res.cloudinary.com/democloud/image/upload/v1/agrosphere/${t}/cms/logo.png`;

describe("SF-C 1: not-found metadata", () => {
  it("is neutral, noindex/nofollow, without a canonical or images", () => {
    const m = notFoundMetadata("Product");
    assert.equal(m.title, "Product not found");
    assert.deepEqual(m.robots, { index: false, follow: false });
    assert.equal(m.alternates?.canonical, null);
    assert.equal((m.openGraph as { images?: unknown }).images, undefined);
  });
  it("every [id] storefront page returns it for a missing entity and still calls notFound()", () => {
    for (const p of ["case-studies", "products", "bundles", "field-officers"]) {
      const s = src(`app/(storefront)/${p}/[id]/page.tsx`);
      assert.match(s, /notFoundMetadata\(/, p);
      assert.match(s, /notFound\(\)/, p);
    }
  });
});

describe("SF-C 2: store name is platform-owned (SRS 0.6 Tenant.name, 2.2.1a)", () => {
  it("branding page explains who to contact and no tenant API writes Tenant.name", () => {
    assert.match(src("app/(dashboard)/dashboard/settings/branding/page.tsx"), /data-store-name-note/);
    assert.doesNotMatch(src("app/api/dashboard/settings/branding/route.ts"), /tenant\.update/);
  });
});

describe("SF-C 4: web manifest", () => {
  it("shape: name from the store, standalone, start_url /, theme from primary, lang", () => {
    const m = buildStorefrontManifest({ tenantName: "  Green Acres Agro Supplies  ", primaryColor: "#112233", logoUrl: cl("a") });
    assert.equal(m.name, "Green Acres Agro Supplies");
    assert.equal(m.short_name, "Green Acres");
    assert.equal(m.start_url, "/");
    assert.equal(m.display, "standalone");
    assert.equal(m.theme_color, "#112233");
    assert.equal(m.lang, "en");
    assert.equal(m.icons?.[0]?.src, cl("a"));
  });
  it("isolation: tenant A's manifest never carries tenant B's data", () => {
    const a = JSON.stringify(buildStorefrontManifest({ tenantName: "Alpha", primaryColor: "#111111", logoUrl: cl("A") }));
    const b = JSON.stringify(buildStorefrontManifest({ tenantName: "Beta", primaryColor: "#222222", logoUrl: cl("B") }));
    assert.ok(!a.includes("Beta") && !a.includes("#222222") && !a.includes("/B/"));
    assert.ok(!b.includes("Alpha") && !b.includes("#111111") && !b.includes("/A/"));
  });
  it("fallback: no logo -> bundled favicon; foreign host icon dropped; bad colour and name fall back", () => {
    const m = buildStorefrontManifest({ tenantName: "", primaryColor: "red", logoUrl: "https://evil.example/x.png", faviconUrl: "http://res.cloudinary.com/x.png" });
    assert.deepEqual(m.icons?.map((i) => i.src), ["/brand/icon-192.png", "/brand/icon-512.png", "/brand/icon-maskable-192.png", "/brand/icon-maskable-512.png", "/brand/agrosphere-favicon.svg"]);
    assert.equal(m.name, "Store");
    assert.equal(m.theme_color, "#1B5E20");
    assert.equal(buildPlatformManifest().name, "AgroSphere");
  });
  it("control characters are stripped from the name", () => {
    assert.equal(buildStorefrontManifest({ tenantName: "A\u0000B\nC", primaryColor: null }).name, "A B C");
  });
  it("CSP allows the manifest and the storefront layout emits theme-color", () => {
    assert.match(src("lib/csp.ts"), /"manifest-src": \["'self'"\]/);
    assert.match(src("app/(storefront)/layout.tsx"), /themeColor:/);
    assert.match(src("app/manifest.ts"), /buildStorefrontManifest/);
  });
});

describe("SF-C 1b: no list-SEO leak on the 404 boundary", () => {
  it("case-study / officer 404 boundaries override the segment layout SEO", () => {
    for (const p of ["case-studies", "field-officers"]) assert.match(src(`app/(storefront)/${p}/[id]/not-found.tsx`), /notFoundMetadata\(/, p);
  });
});

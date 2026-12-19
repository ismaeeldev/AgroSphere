// SF-B attack tests (static/pure, no DB): open-redirect corpus and the customer data export contract.
// Run: npx tsx tests/storefront/sfb-attack.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isValidRedirectTarget } from "../../lib/redirect-validation";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("open redirect corpus", () => {
  const bad = [
    "//evil.com", "/\\evil.com", "/\\/evil.com", "https://evil.com", "javascript:alert(1)", "data:text/html,x", "evil.com", "",
    "   ", "/\t/evil.com", "/\n/evil.com", "/%2f%2fevil.com", "/%2F%2Fevil.com", "/.//evil.com", "/./\\evil.com", "///evil.com", "\\\\evil.com", "http:/evil.com",
  ];
  for (const b of bad) it(`rejects ${JSON.stringify(b)}`, () => assert.equal(isValidRedirectTarget(b), false));
  for (const g of ["/", "/checkout", "/profile/orders/abc?x=1", "/products?q=a%20b"]) it(`accepts ${g}`, () => assert.equal(isValidRedirectTarget(g), true));
  it("rejects null/undefined", () => {
    assert.equal(isValidRedirectTarget(null), false);
    assert.equal(isValidRedirectTarget(undefined), false);
  });
});

describe("customer data export (SF-B-01)", () => {
  const route = read("app/api/storefront/profile/export/route.ts");
  const lib = read("lib/profile/export-data.ts");
  it("is POST-only, CSRF-wrapped, auth-gated, rate limited and no-store", () => {
    assert.match(route, /export const POST = withErrorHandling\(withCsrfCheck/);
    assert.doesNotMatch(route, /export const GET/);
    assert.match(route, /resolveCustomerCaller/);
    assert.match(route, /limit\(/);
    assert.match(route, /no-store/);
  });
  it("scopes every query by tenant and customer and never selects secrets", () => {
    const wheres = lib.match(/where: \{[^}]*\}/g) ?? [];
    assert.ok(wheres.length >= 7);
    for (const w of wheres) assert.match(w, /tenantId/);
    assert.doesNotMatch(lib.replace(/\/\/.*$/gm, ""),/passwordHash|mfaSecret|sessionVersion|stripe/i);
  });
});

describe("auth loading states live inside the shell (SF-B-02, login CLS 0.042 @390)", () => {
  for (const p of ["login", "signup"]) {
    it(`${p}/loading.tsx is a form-column skeleton, not a centered viewport-height card`, () => {
      assert.equal(existsSync(join(ROOT, `app/(storefront)/${p}/layout.tsx`)), true);
      const src = read(`app/(storefront)/${p}/loading.tsx`);
      assert.doesNotMatch(src.replace(/\/\/.*$/gm, ""), /min-h-\[70vh\]|py-24|ShimmeringSkeleton/);
      assert.match(src, /AuthSkeleton/);
    });
  }
});

describe("empty checkout redirects to /cart (SF-B-04, live CLS 0.25-0.32)", () => {
  it("checkout/page.tsx redirects an empty cart before rendering", () => {
    assert.match(read("app/(storefront)/checkout/page.tsx"), /cart\.items\.length === 0 && bundleViews\.length === 0\) redirect\("\/cart"\)/);
  });
});

describe("returns page minimum order shows the store currency (SF-B-05) and order detail has no streaming 404 swap (SF-B-06)", () => {
  it("formatMinimumOrder formats with currency, falls back to a plain number", async () => {
    const { formatMinimumOrder } = await import("../../lib/store-policies/shared");
    assert.equal(formatMinimumOrder(150, "USD"), "$150.00");
    assert.equal(formatMinimumOrder(150, null), "150.00");
    assert.equal(formatMinimumOrder(150, "NOT_A_CODE"), "150.00");
  });
  it("returns page uses it", () => assert.match(read("app/(storefront)/returns/page.tsx"), /formatMinimumOrder\(policies\.minimumOrderAmount, currency\)/));
  it("order detail keeps its own loading.tsx (the inherited /profile skeleton is far taller: live not-found CLS 0.0855 vs 0.0225)", () => {
    assert.equal(existsSync(join(ROOT, "app/(storefront)/profile/orders/[id]/loading.tsx")), true);
    assert.match(read("app/(storefront)/profile/orders/[id]/page.tsx"), /if \(!order\) notFound\(\)/);
  });
});

describe("order-not-found keeps the skeleton's box (SF-B-06)", () => {
  const d = "app/(storefront)/profile/orders/[id]";
  it("loading and not-found share OrderDetailSkeleton; not-found is noindex and keeps the h1", () => {
    assert.match(read(`${d}/loading.tsx`), /OrderDetailSkeleton/);
    const nf = read(`${d}/not-found.tsx`);
    assert.match(nf, /<OrderDetailSkeleton className="invisible"/);
    assert.match(nf, /index: false/);
    assert.match(nf, /<h1/);
  });
});

describe("order skeleton keeps the footer below the first screen (SF-B-06, live valid-order CLS 0.0125 @1440)", () => {
  it("OrderDetailSkeleton has a viewport-based min-height", () => assert.match(read("components/storefront/profile/OrderDetailSkeleton.tsx"), /min-h-\[calc\(100svh\+6rem\)\]/));
});

describe("SF-B-07 order ownership check runs under tenant context", () => {
  it("customerOwnsOrder uses withTenantContext (Order has forced RLS; a bare prisma query sees no rows and 404s every valid order)", () => {
    const src = read("lib/profile/order-owner.ts");
    assert.ok(src.includes("withTenantContext"), "must query inside withTenantContext");
    assert.ok(!/from\s+["']@\/lib\/prisma["']/.test(src), "must not import the bare prisma client");
  });
  it("does not swallow database errors as 'not owned'", () => {
    assert.ok(!/catch\s*\{\s*return false/.test(read("lib/profile/order-owner.ts")));
  });
});

// Platform audit (group C) batch 4: login returnTo keeps the query, tenantOrigin scheme on localhost, staff tablet columns, 404 title.
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-platform-audit2.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { returnToWithSearch, RETURN_TO_MAX_LENGTH, dashboardLoginUrl } from "../../lib/dashboard-login-redirect";
import { tenantOrigin } from "../../lib/stripe/connect";
const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

describe("returnToWithSearch", () => {
  it("keeps a safe query string", () => {
    assert.equal(returnToWithSearch("/dashboard/products", "?page=2&q=urea"), "/dashboard/products?page=2&q=urea");
  });
  it("returns the bare path with no or empty query", () => {
    assert.equal(returnToWithSearch("/dashboard/products", ""), "/dashboard/products");
    assert.equal(returnToWithSearch("/dashboard/products", "?"), "/dashboard/products");
    assert.equal(returnToWithSearch("/dashboard/products", null), "/dashboard/products");
  });
  it("drops the query when too long, or with backslashes / control characters", () => {
    assert.equal(returnToWithSearch("/dashboard/products", "?q=" + "a".repeat(RETURN_TO_MAX_LENGTH)), "/dashboard/products");
    assert.equal(returnToWithSearch("/dashboard/products", "?q=a\\b"), "/dashboard/products");
    assert.equal(returnToWithSearch("/dashboard/products", "?q=a\u0001"), "/dashboard/products");
  });
  it("never keeps a query for auth screens or non-dashboard paths", () => {
    assert.equal(returnToWithSearch("/dashboard/login", "?x=1"), "/dashboard/login");
    assert.equal(returnToWithSearch("//evil.example/dashboard/x", "?x=1"), "//evil.example/dashboard/x");
  });
  it("a preserved query survives dashboardLoginUrl encoding", () => {
    const url = dashboardLoginUrl(returnToWithSearch("/dashboard/orders", "?status=open&page=3"));
    assert.equal(new URL(url, "http://x").searchParams.get("returnTo"), "/dashboard/orders?status=open&page=3");
  });
  it("proxy forwards the server-set x-search, the layout and the client guard use it", () => {
    assert.match(src("proxy.ts"), /h\.set\("x-search"/);
    assert.match(src("proxy.ts"), /requestHeaders\.set\("x-search"/);
    assert.match(src("app/(dashboard)/layout.tsx"), /returnToWithSearch\(pathname, requestHeaders\.get\("x-search"\)\)/);
    assert.match(src("components/dashboard/layout/SessionExpiryGuard.tsx"), /returnToWithSearch\(here, window\.location\.search\)/);
  });
});

describe("login notice", () => {
  it("layout does not bounce a just-signed-out user (notice present) away from the login form", () => {
    const s = src("app/(dashboard)/layout.tsx");
    assert.ok(s.includes("justSignedOut = /[?&]notice=/.test(requestHeaders.get(\"x-search\")"));
    assert.ok(s.includes("startsWith(\"/dashboard/login\") && !justSignedOut"));
  });
});

describe("tenantOrigin scheme", () => {
  it("is http for a localhost root domain even in a production build", () => {
    assert.equal(tenantOrigin("demo", env({ NODE_ENV: "production", ROOT_DOMAIN: "localhost:3300" })), "http://demo.localhost:3300");
    assert.equal(tenantOrigin("demo", env({ NODE_ENV: "production", ROOT_DOMAIN: "dev.localhost" })), "http://demo.dev.localhost");
  });
  it("is https for a real domain in production and http outside production", () => {
    assert.equal(tenantOrigin("acme", env({ NODE_ENV: "production", ROOT_DOMAIN: "agrosphere.com" })), "https://acme.agrosphere.com");
    assert.equal(tenantOrigin("acme", env({ NODE_ENV: "development", ROOT_DOMAIN: "agrosphere.com" })), "http://acme.agrosphere.com");
  });
});

describe("staff table and 404 title", () => {
  it("Joined/Sent columns drop out below lg so Actions stay visible at tablet width", () => {
    const s = src("components/dashboard/staff/StaffManagementClient.tsx");
    assert.equal((s.match(/meta: \{ className: "max-lg:hidden" \}/g) ?? []).length, 2);
  });
  it("404 sets its tab title on the client as well as in metadata", () => {
    assert.match(src("components/dashboard/layout/DashboardNotFoundView.tsx"), /<DocumentTitle title="Page not found \| AgroSphere" \/>/);
  });
});

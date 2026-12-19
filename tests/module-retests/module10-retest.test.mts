// Module 10 re-test (no network, no DB): dose math, haversine, case-study helpers, static route/CSP/token scans,
// renderToString states. Run: npx tsx tests/module-retests/module10-retest.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { computeRequiredQuantity, parseMultiplier, parseBaseDoseValue } from "../../lib/dosage/shared";
import { formatDoseQuantity } from "../../lib/dosage/area-param";
import { calculateDistance, formatDistanceAndTime } from "../../lib/locationUtils";
import { clampPercent, parseTagParam } from "../../lib/storefront/case-studies";
import { isProductLinkLive } from "../../lib/case-studies/product-link";
import { safeImageUrl } from "../../lib/storefront/home-content";

const read = (p: string) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");

describe("10.1 dose math", () => {
  it("formula and bounds", () => {
    assert.equal(computeRequiredQuantity({ baseDose: 2.5, areaInAcres: 4.5, cropMultiplier: 1.2, severityMultiplier: 3 }), 40.5);
    assert.equal(parseMultiplier("0.1").ok, true);
    assert.equal(parseMultiplier(5).ok, true);
    for (const bad of [0.09, 5.01, NaN, Infinity, "", "abc", 1.234, null, undefined]) assert.equal(parseMultiplier(bad).ok, false, String(bad));
    for (const bad of [0, -1, NaN, Infinity, 100001, 0.0001, "x"]) assert.equal(parseBaseDoseValue(bad).ok, false, String(bad));
    assert.equal(parseBaseDoseValue("0.001").ok, true);
  });
  it("formatting never yields NaN/Infinity/0 for a positive dose", () => {
    assert.equal(formatDoseQuantity(40.5), "40.5");
    assert.equal(formatDoseQuantity(0.004), "< 0.01");
    assert.equal(formatDoseQuantity(NaN), "0");
    assert.equal(formatDoseQuantity(Infinity), "0");
    assert.equal(formatDoseQuantity(0), "0");
    const worst = computeRequiredQuantity({ baseDose: 100000, areaInAcres: 100000, cropMultiplier: 5, severityMultiplier: 5 });
    assert.match(formatDoseQuantity(worst), /^\d+$/);
  });
});

describe("10.3 distance", () => {
  it("haversine in km", () => {
    assert.ok(Math.abs(calculateDistance(51.5074, -0.1278, 48.8566, 2.3522) - 343.5) < 1.5);
    assert.equal(calculateDistance(10, 10, 10, 10), 0);
    assert.ok(Math.abs(calculateDistance(0, 0, 0, 180) - 20015) < 5);
    assert.equal(formatDistanceAndTime(NaN), "Distance unavailable");
    assert.doesNotMatch(formatDistanceAndTime(Infinity), /NaN|Infinity/);
  });
});

describe("10.2 helpers", () => {
  it("clampPercent, tag param, link live, image safety", () => {
    assert.equal(clampPercent(NaN), 0); assert.equal(clampPercent(150), 100); assert.equal(clampPercent(-4), 0); assert.equal(clampPercent(33.6), 34);
    assert.equal(parseTagParam("  Blight  Leaf "), "blight leaf"); assert.equal(parseTagParam(""), null); assert.equal(parseTagParam(undefined), null);
    assert.equal(isProductLinkLive(null), false); assert.equal(isProductLinkLive({ archivedAt: null }), true); assert.equal(isProductLinkLive({ archivedAt: new Date() }), false);
    assert.equal(safeImageUrl("javascript:alert(1)"), null); assert.equal(safeImageUrl("//evil.com/x"), null); assert.equal(safeImageUrl("/\\evil.com"), null);
    assert.equal(safeImageUrl("https://res.cloudinary.com/x.jpg"), "https://res.cloudinary.com/x.jpg");
  });
});

describe("static: routes, CSRF, CSP, tokens, nearby privacy", () => {
  const mutating = [
    "app/api/storefront/profile/delete-account/route.ts", "app/api/storefront/profile/email-change/route.ts",
    "app/api/storefront/profile/orders/[id]/cancel/route.ts", "app/api/storefront/profile/orders/[id]/reorder/route.ts",
    "app/api/storefront/profile/orders/[id]/invoice/route.ts", "app/api/storefront/field-officers/[listingId]/reveal-contact/route.ts",
  ];
  it("every mutating Module 10 route is CSRF-checked with the tenant subdomain and error-wrapped", () => {
    for (const f of mutating) {
      const s = read(f);
      assert.match(s, /withCsrfCheck\(tenantSubdomainFromRequest/, f);
      assert.match(s, /withErrorHandling\(/, f);
    }
  });
  it("customer-scoped routes resolve the caller from the session, never the body", () => {
    for (const f of mutating.filter((x) => !x.includes("field-officers"))) assert.match(read(f), /resolveCustomerCaller/, f);
  });
  it("map payload never carries phone / whatsapp values; reveal is rate limited before lookup", () => {
    const r = read("app/api/storefront/field-officers/route.ts");
    assert.match(r, /hasPhone: !!r\.officer\.phone/);
    assert.doesNotMatch(r, /phone: r\.officer\.phone|whatsapp: r\.officer\.whatsapp/);
    const v = read("app/api/storefront/field-officers/[listingId]/reveal-contact/route.ts");
    assert.ok(v.indexOf('checkNearbyRateLimit("reveal"') < v.indexOf("officerTenantListing.findFirst"));
    assert.match(r, /take: 500/);
  });
  it("CSP allows the tile hosts and Nominatim; no inline style/script in Module 10 UI", () => {
    const csp = read("lib/csp.ts");
    for (const host of ["tile.openstreetmap.org", "server.arcgisonline.com", "nominatim.openstreetmap.org"]) assert.ok(csp.includes(host), host);
    for (const f of ["components/storefront/nearby-help/NearbyHelpClient.tsx", "app/(storefront)/precision-dose/PrecisionDoseClient.tsx"]) {
      assert.doesNotMatch(read(f), /<style[\s>]|dangerouslySetInnerHTML/, f);
    }
  });
  it("erasure is audited and classified; uses the shared diagnosis anonymiser", () => {
    assert.match(read("lib/audit/action-labels.ts"), /CUSTOMER_ACCOUNT_ERASED: "visible"/);
    assert.match(read("lib/profile/delete-account.ts"), /anonymizeDiagnosisRows/);
  });
  it("list alternatives remain (14.7)", () => {
    assert.match(read("components/storefront/nearby-help/NearbyHelpClient.tsx"), /sorted\.map/);
  });
});

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const wrap = (el: ReactElement) => renderToString(h(AppRouterContext.Provider, { value: router as never }, el));
describe("UI states via renderToString", () => {
  it("dose calculator: not set up, load error, manual area", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const sev = { low: 1, moderate: 2, severe: 3 };
    const empty = wrap(h(PrecisionDoseClient, { data: { crops: [], products: [], severity: sev } }));
    assert.match(empty, /isn&#x27;t set up yet/);
    const err = wrap(h(PrecisionDoseClient, { data: { crops: null, products: null, severity: null } }));
    assert.match(err, /Couldn&#x27;t load crop options/);
    const pre = wrap(h(PrecisionDoseClient, { data: { crops: [{ id: "c", name: "Wheat", icon: "x", multiplier: 1 }], products: [{ id: "d", productId: "p", productName: "P", productImage: null, baseDoseValue: 1, baseDoseUnit: "liters", description: "" }], severity: sev } }));
    assert.doesNotMatch(pre, /Pre-filled/);
    assert.match(pre, /placeholder="e.g. 2"/);
    for (const html of [empty, err, pre]) assert.doesNotMatch(html, /NaN|Infinity|undefined|\[object/);
  });
});

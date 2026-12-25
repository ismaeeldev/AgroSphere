// Commerce live-audit regressions (source-level). Run: npx tsx tests/dashboard/dashboard-commerce-audit.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

describe("commerce live audit", () => {
  it("order detail API returns discountAmount and the UI shows a Discount line", () => {
    assert.match(read("app/api/dashboard/orders/[id]/route.ts"), /discountAmount: Number\(order\.discountAmount\)/);
    const ui = read("components/dashboard/orders/OrderDetailClient.tsx");
    assert.match(ui, /discountAmount\?: number/);
    assert.match(ui, /Discount<\/dt>/);
  });
  it("Home deltas cap huge percentages and keep the exact figure in a title", () => {
    assert.match(read("components/dashboard/home/Panels.tsx"), />999/);
    // The Home revenue delta moved from HomeWidgets into the shared KpiCard chip; the cap copy and exact-figure title live there now.
    assert.match(read("components/dashboard/ui/KpiCard.tsx"), /more than 999/);
    assert.match(read("components/dashboard/ui/KpiCard.tsx"), /Exact change/);
  });
  it("products list keeps the stock cell one line and the dosage nudge on the name cell, thumb uses SafeImg whose onError falls back", () => {
    const s = read("components/dashboard/products/ProductsListClient.tsx");
    const stock = s.slice(s.indexOf('accessorKey: "stock"'), s.indexOf('accessorKey: "stock"') + 2500);
    assert.doesNotMatch(stock.split("regulatoryClass")[0], /No dosage config/);
    assert.match(s, /<SafeImg\b/);
    assert.match(read("components/dashboard/SafeImg.tsx"), /onError=\{\(\) => setFailed\(true\)\}/);
  });
  it("orders list caps the customer column so Payment stays visible at 1280", () => {
    assert.match(read("components/dashboard/orders/OrdersListClient.tsx"), /max-w-\[11rem\] xl:max-w-\[14rem\]/);
  });
  it("empty product list and locked-plan preview keep their page chrome", () => {
    assert.match(read("components/dashboard/products/ProductsListClient.tsx"), /<PageHeader className="pb-0" title="Products" description="Your storefront catalog."/);
    assert.match(read("components/dashboard/PlanLockedPreview.tsx"), /border-0 bg-transparent/);
  });
  it("categories and products lists surface load failures instead of a misleading empty/stale state", () => {
    assert.match(read("components/dashboard/categories/CategoriesGridClient.tsx"), /ListErrorPanel noun="categories"/);
    assert.match(read("components/dashboard/products/ProductsListClient.tsx"), /loadError && !loading \? \(/);
  });
});

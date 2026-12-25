// 17.10 steps 10.0, 10.1, 10.2: coverage table vs the real app/(storefront) tree, PAGE_KEYS / SQL CHECK parity, slot + locked-region validation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PAGE_COVERAGE, GLOBAL_COVERAGE, ALL_PAGE_KEYS, BASE_PAGE_KEYS, EXTENDED_PAGE_KEYS } from "../../lib/cms/page-coverage";
import { PAGE_KEYS, isPageKey, KIND_C_PAGE_KEYS } from "../../lib/cms/shared";
import { validateSlotLayout } from "../../lib/cms/layout-validation";
import { BlockSlot } from "../../components/storefront/edit/BlockSlot";
import { LockedRegion } from "../../components/storefront/edit/LockedRegion";

const ROOT = join(import.meta.dirname, "..", "..");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else out.push(p); }
  return out;
}
const pageFiles = walk(join(ROOT, "app/(storefront)")).filter((f) => /[\\/]page\.tsx$/.test(f));
const routeOf = (f: string) => {
  const rel = f.slice(join(ROOT, "app/(storefront)").length).replace(/\\/g, "/").replace(/\/page\.tsx$/, "");
  const r = rel.split("/").filter((s) => s && !/^\(.*\)$/.test(s)).join("/");
  return "/" + r;
};

test("every app/(storefront) page.tsx route is classified in page-coverage.ts (fails when a new route is added unclassified)", () => {
  const routes = pageFiles.map(routeOf).sort();
  assert.equal(routes.length, 31, "31 page.tsx files = 29 built-in routes + the catch-all 404 template + the 17.13 custom page route /p/[slug]");
  const table = new Set(PAGE_COVERAGE.map((e) => e.route));
  const missing = routes.filter((r) => !table.has(r));
  assert.deepEqual(missing, [], `unclassified storefront route(s): ${missing.join(", ")}. Add them to lib/cms/page-coverage.ts`);
  const stale = [...table].filter((r) => !routes.includes(r));
  assert.deepEqual(stale, [], `coverage rows with no page.tsx: ${stale.join(", ")}`);
  assert.equal(table.size, PAGE_COVERAGE.length, "no duplicate routes");
});
test("every row has a kind, a public path, valid slots; Kind B/C pages have a locked region; About is /about", () => {
  for (const e of [...PAGE_COVERAGE, ...GLOBAL_COVERAGE]) {
    assert.ok(["A", "B", "C", "global"].includes(e.kind), e.route);
    assert.ok(e.publicPath.startsWith("/") || e.publicPath === "*", e.route);
    if (e.kind === "B" || e.kind === "C") assert.ok(e.locked.length > 0, `${e.route} must declare a locked region`);
    if (e.pageKey !== null && e.pageKey !== "global") assert.ok(ALL_PAGE_KEYS.includes(e.pageKey), `${e.route}: ${e.pageKey} not in the CHECK list`);
  }
  assert.equal(PAGE_COVERAGE.find((e) => e.route === "/our-story")?.publicPath, "/about");
});
test("every Kind C pageKey is in KIND_C_PAGE_KEYS (publish-permission rule)", () => {
  for (const e of PAGE_COVERAGE.filter((x) => x.kind === "C" && x.pageKey)) assert.ok(KIND_C_PAGE_KEYS.includes(e.pageKey!), e.pageKey!);
});

// ---- 10.1 parity ----------------------------------------------------------------------------------------------------------------------
function sqlKeys(): string[] {
  const dir = join(ROOT, "prisma/migrations");
  const files = readdirSync(dir).sort().map((d) => join(dir, d, "migration.sql")).filter((p) => { try { return readFileSync(p, "utf8").includes('"PageConfig_pageKey_known"'); } catch { return false; } });
  const sql = readFileSync(files[files.length - 1], "utf8");
  const m = /ADD CONSTRAINT "PageConfig_pageKey_known"\s+CHECK \("pageKey" IN \(([^)]*)\)/.exec(sql);
  assert.ok(m, "newest PageConfig_pageKey_known definition found");
  return [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
test("SQL CHECK list == BASE + EXTENDED keys exactly == TS PAGE_KEYS (10.1: exact parity)", () => {
  const sql = sqlKeys();
  assert.deepEqual([...sql].sort(), [...ALL_PAGE_KEYS].sort());
  assert.deepEqual([...BASE_PAGE_KEYS].sort(), [...PAGE_KEYS].filter((k) => (BASE_PAGE_KEYS as readonly string[]).includes(k)).sort());
  for (const k of PAGE_KEYS) assert.ok(sql.includes(k), `PAGE_KEYS value ${k} missing from the SQL CHECK`);
  assert.deepEqual([...PAGE_KEYS].sort(), [...sql].sort(), "TS PAGE_KEYS and the SQL CHECK list are identical");
  assert.equal(PAGE_KEYS.length, 25);
  assert.equal(new Set(ALL_PAGE_KEYS).size, ALL_PAGE_KEYS.length, "no duplicate keys");
  assert.equal(EXTENDED_PAGE_KEYS.length, 17);
});
test("isPageKey rejects custom:* and unknown keys", () => {
  assert.equal(isPageKey("custom:abcd1234"), false);
  assert.equal(isPageKey("custom:"), false);
  assert.equal(isPageKey("nope"), false);
  assert.equal(isPageKey("home"), true);
});

// ---- 10.2 -----------------------------------------------------------------------------------------------------------------------------
test("validateSlotLayout accepts declared slots and rejects structural violations", () => {
  assert.deepEqual(validateSlotLayout("cart", { slots: { "above-content": ["text-aaaa1111"], "below-content": [] } }), { ok: true });
  assert.deepEqual(validateSlotLayout("product-detail", { slots: { "below-details": ["text-aaaa1111"] } }), { ok: true });
  const code = (r: ReturnType<typeof validateSlotLayout>) => (r.ok ? "ok" : r.code);
  assert.equal(code(validateSlotLayout("cart", { slots: { "cart-core": ["text-aaaa1111"] } })), "locked_region", "slot named after a locked region");
  assert.equal(code(validateSlotLayout("checkout", { slots: { "checkout-core": [] } })), "locked_region");
  assert.equal(code(validateSlotLayout("cart", { slots: { "below-details": [] } })), "unknown_slot");
  assert.equal(code(validateSlotLayout("cart", { slots: { main: [] } })), "unknown_slot", "Kind C has no main slot");
  assert.equal(code(validateSlotLayout("login", { slots: { "inside-form": ["text-aaaa1111"] } })), "unknown_slot");
  assert.equal(code(validateSlotLayout("custom:abcd1234", { slots: {} })), "ok", "17.13: a well-formed custom:<id> key is a Kind A page");
  assert.equal(code(validateSlotLayout("custom:BAD", { slots: {} })), "unknown_page", "a malformed custom key stays unknown");
  assert.equal(code(validateSlotLayout("nope", { slots: {} })), "unknown_page");
  assert.equal(code(validateSlotLayout("cart", { slots: { "above-content": ["cart-core"] } })), "locked_region", "locked id inside a slot");
  assert.equal(code(validateSlotLayout("cart", { slots: { "above-content": ["text-aaaa1111"], "below-content": ["text-aaaa1111"] } })), "validation", "duplicate id");
  assert.equal(code(validateSlotLayout("cart", { slots: { "above-content": ["BAD ID"] } })), "validation");
  assert.equal(code(validateSlotLayout("cart", { slots: { "above-content": Array.from({ length: 21 }, (_, i) => `text-aaaa${1000 + i}`) } })), "validation");
});
test("validateSlotLayout refuses removing or hiding a locked region", () => {
  assert.equal(validateSlotLayout("checkout", { slots: {}, hiddenRegions: ["checkout-core"] }).ok, false);
  assert.equal(validateSlotLayout("checkout", { slots: {}, presentRegions: [] }).ok, false);
  assert.equal(validateSlotLayout("checkout", { slots: {}, presentRegions: ["checkout-core"] }).ok, true);
});
test("BlockSlot and LockedRegion render children only for visitors (identical HTML), wrappers only in edit mode", () => {
  const kid = createElement("p", null, "x");
  assert.equal(renderToStaticMarkup(createElement(BlockSlot, { slot: "above-content", editMode: false }, kid)), "<p>x</p>");
  assert.equal(renderToStaticMarkup(createElement(BlockSlot, { slot: "above-content", editMode: false })), "");
  assert.equal(renderToStaticMarkup(createElement(LockedRegion, { regionId: "cart-core", label: "Cart", editMode: false }, kid)), "<p>x</p>");
  assert.match(renderToStaticMarkup(createElement(BlockSlot, { slot: "above-content", editMode: true }, kid)), /data-cms-slot="above-content"/);
  assert.match(renderToStaticMarkup(createElement(LockedRegion, { regionId: "cart-core", label: "Cart", editMode: true }, kid)), /data-cms-locked-region="cart-core"/);
});

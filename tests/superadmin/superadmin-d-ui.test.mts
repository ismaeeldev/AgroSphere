// Unit tests for Super Admin UI helpers (date ranges, saved views, count-up safety). Run: npx tsx tests/superadmin/superadmin-d-ui.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import { resolveRange, comparisonFor, pctChange } from "../../components/platform/ui/date-range";
import { readViews, saveView, deleteView } from "../../components/platform/ui/saved-views";

const now = new Date("2026-11-17T10:00:00Z");
const r30 = resolveRange("30d", "previous", now);
assert.deepEqual(r30.range, { from: "2026-10-19", to: "2026-11-17" });
assert.deepEqual(r30.compare, { from: "2026-09-19", to: "2026-10-18" }, "previous = equal length, adjacent");
assert.deepEqual(resolveRange("mtd", "none", now), { range: { from: "2026-11-01", to: "2026-11-17" }, compare: null });
assert.deepEqual(resolveRange("ytd", "year", now).compare, { from: "2025-01-01", to: "2025-11-17" });
assert.deepEqual(comparisonFor({ from: "2024-02-29", to: "2024-02-29" }, "year"), { from: "2023-03-01", to: "2023-03-01" }, "leap day rolls forward");
assert.equal(pctChange(10, 0), null);
assert.equal(pctChange(Number.NaN, 5), null);
assert.equal(pctChange(150, 100), 50);

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const s = mem();
assert.deepEqual(readViews("t", s), []);
assert.equal(saveView("t", { name: "  ", query: "a=1" }, s), null, "empty name rejected");
saveView("t", { name: "Suspended", query: "?status=suspended" }, s);
saveView("t", { name: "suspended", query: "status=suspended&q=x" }, s);
assert.equal(readViews("t", s).length, 1, "same name (case-insensitive) overwrites");
assert.equal(readViews("t", s)[0].query, "status=suspended&q=x");
assert.deepEqual(deleteView("t", "suspended", s), []);
s.setItem("agro-sa-views:t", "{not json");
assert.deepEqual(readViews("t", s), [], "corrupt storage is ignored");
const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
assert.deepEqual(readViews("t", throwing), []);
assert.equal(saveView("t", { name: "x", query: "" }, throwing), null);

const layout = fs.readFileSync("app/(platform)/layout.tsx", "utf8");
assert.match(layout, /PageTransition/, "layout wraps pages in PageTransition");
assert.match(layout, /DASH_THEME_SCRIPT/, "pre-paint theme script present");
const tr = fs.readFileSync("components/platform/layout/PageTransition.tsx", "utf8");
assert.match(tr, /motion-reduce:animate-none/, "transition is reduced-motion safe");
console.log("superadmin-d-ui: all assertions passed");

// Component tests (renderToString) for the chart kit + KpiCard states. Run: npx tsx tests/dashboard/dashboard-charts.test.mts
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { KpiCard, KpiDeltaChip } from "../../components/dashboard/ui/KpiCard";
import { FunnelChart } from "../../components/dashboard/charts/FunnelChart";
import { Heatmap, stepFor } from "../../components/dashboard/charts/Heatmap";
import { Sparkline } from "../../components/dashboard/charts/Sparkline";
import { CartesianChart } from "../../components/dashboard/charts/CartesianChart";
import { DonutChart } from "../../components/dashboard/charts/DonutChart";

const r = (e: Parameters<typeof renderToString>[0]) => renderToString(e).replace(/<!-- -->/g, "");
let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok - ${name}`); };
const base = { xKey: "x", series: [{ key: "v", label: "Revenue" }], format: { kind: "money", currency: "USD" } as const, ariaLabel: "Rev" };

t("KpiCard value, delta text, definition button, tabular", () => {
  const html = r(h(KpiCard, { label: "Revenue", value: 123456, format: { kind: "money", currency: "USD" }, delta: { current: 120, previous: 100, periodLabel: "vs last month" }, definition: { text: "x", range: "May" } }));
  assert.match(html, /\$1,234\.56/); assert.match(html, /\+20%/); assert.match(html, /How Revenue is calculated/); assert.match(html, /tabular-nums/);
});
t("KpiCard delta n/a for zero/null base, never Infinity/NaN", () => {
  for (const prev of [0, null, -3]) {
    const html = r(h(KpiDeltaChip, { delta: { current: 50, previous: prev, periodLabel: "vs prior" } }));
    assert.match(html, /n\/a/); assert.doesNotMatch(html, /Infinity|NaN/);
  }
});
t("KpiCard invert colours a rise as bad", () => {
  assert.match(r(h(KpiDeltaChip, { delta: { current: 20, previous: 10, periodLabel: "p", invert: true } })), /text-destructive/);
});
t("KpiCard loading and empty states", () => {
  assert.match(r(h(KpiCard, { label: "Orders", value: 1, format: { kind: "number" }, loading: true })), /aria-label="Loading Orders"/);
  const e = r(h(KpiCard, { label: "Orders", value: null, format: { kind: "number" }, emptyText: "No orders yet" }));
  assert.match(e, /No orders yet/); assert.doesNotMatch(e, /NaN/);
});
t("Sparkline described, needs 2 points, flat zero does not explode", () => {
  assert.match(r(h(Sparkline, { values: [1, 3, 2], label: "trend" })), /role="img" aria-label="trend"/);
  assert.equal(r(h(Sparkline, { values: [1], label: "x" })), "");
  assert.doesNotMatch(r(h(Sparkline, { values: [0, 0, 0], label: "z" })), /NaN/);
});
t("FunnelChart shows exact counts, share of first and of previous, no clamp to hide growth", () => {
  const html = r(h(FunnelChart, { ariaLabel: "f", steps: [{ label: "A", value: 10 }, { label: "B", value: 5 }, { label: "C", value: 6 }] }));
  assert.match(html, /50% of first/); assert.match(html, /120% of previous step/);
  assert.match(r(h(FunnelChart, { ariaLabel: "f", steps: [{ label: "A", value: 0 }] })), /n\/a/);
});
t("Heatmap prints values, en dash for unreached, quantised steps", () => {
  const html = r(h(Heatmap, { rowLabel: "Cohort", rowHeaders: [{ key: "a", label: "2026-01" }], colHeaders: ["M0", "M1"], cells: [[100, null]], format: (v) => `${v}%`, caption: "c" }));
  assert.match(html, /100%/); assert.match(html, /not reached yet/);
  assert.equal(stepFor(0, 100), 0); assert.equal(stepFor(100, 100), 4); assert.equal(stepFor(null, 100), 0);
});
t("Chart states: loading / error / empty reserve the same height class (zero CLS)", () => {
  const h1 = "h-40";
  const L = r(h(CartesianChart, { ...base, variant: "line", data: [], loading: true, heightClass: h1 }));
  const E = r(h(CartesianChart, { ...base, variant: "line", data: [], error: "Boom", heightClass: h1 }));
  const M = r(h(CartesianChart, { ...base, variant: "bar", data: [], heightClass: h1, emptyText: "Nothing" }));
  for (const s of [L, E, M]) assert.match(s, /h-40/);
  assert.match(L, /role="status"/); assert.match(E, /role="alert"/); assert.match(M, /Nothing/);
});
t("Chart with data: aria-labelled group, table toggle, legend only for >1 series", () => {
  const one = r(h(CartesianChart, { ...base, variant: "area", data: [{ x: "2026-01-01", v: 100 }] }));
  assert.match(one, /role="group" aria-label="Rev"/); assert.match(one, /View as table/); assert.doesNotMatch(one, /show or hide/);
  const two = r(h(CartesianChart, { ...base, series: [{ key: "v", label: "A" }, { key: "w", label: "B" }], variant: "line", data: [{ x: "a", v: 1, w: 2 }] }));
  assert.match(two, /aria-pressed="true"/);
});
t("Donut renders total and per-slice share", () => {
  const html = r(h(DonutChart, { ariaLabel: "d", format: { kind: "number" }, slices: [{ key: "a", label: "A", value: 3 }, { key: "b", label: "B", value: 1 }] }));
  assert.match(html, /75%/); assert.match(html, /25%/);
});
console.log(`${n} passed`);

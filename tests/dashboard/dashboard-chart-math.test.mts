import assert from "node:assert/strict";
import { computeDelta, formatBucket, formatCompact, formatValue, niceMoneyTicks, niceTicks, ratioPercent, toMinor } from "../../lib/dashboard/chart-math";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok - ${name}`); };

t("toMinor has no float drift (19.99*100, 0.1+0.2 style)", () => {
  assert.equal(toMinor(19.99), 1999);
  assert.equal(toMinor(1.005 * 3), 301);
  assert.equal(toMinor(0.1 + 0.2), 30);
  assert.equal(toMinor(1000, "JPY"), 1000);
  assert.equal(toMinor(Number.NaN), 0);
});
t("formatValue money from minor units, locale aware, JPY has no decimals", () => {
  assert.equal(formatValue(123456, { kind: "money", currency: "USD" }), "$1,234.56");
  assert.equal(formatValue(123456, { kind: "money", currency: "EUR", locale: "de-DE" }).replace(/\s/g, " "), "1.234,56 €");
  assert.equal(formatValue(1500, { kind: "money", currency: "JPY", locale: "ja-JP" }).replace("￥", "¥"), "¥1,500");
  assert.equal(formatValue(null, { kind: "money" }), "n/a");
  assert.equal(formatValue(Infinity, { kind: "number" }), "n/a");
  assert.equal(formatValue(12.34, { kind: "percent" }), "12.3%");
});
t("formatCompact", () => {
  assert.equal(formatCompact(250000, { kind: "money", currency: "USD" }), "$2.5K");
  assert.equal(formatCompact(5000, { kind: "money", currency: "USD" }), "$50");
  assert.equal(formatCompact(1200000, { kind: "number" }), "1.2M");
});
t("niceTicks includes zero, equal steps, covers max", () => {
  const r = niceTicks(0, 87);
  assert.deepEqual(r.ticks, [0, 25, 50, 75, 100]);
  const z = niceTicks(0, 0);
  assert.deepEqual(z.domain, [0, 1]);
  const neg = niceTicks(-30, 70);
  assert.ok(neg.ticks.includes(0) && neg.domain[0] <= -30 && neg.domain[1] >= 70);
  const frac = niceTicks(0, 0.7);
  assert.ok(frac.domain[1] >= 0.7);
});
t("niceMoneyTicks land on whole units, no duplicate labels", () => {
  const r = niceMoneyTicks(0, 123456, "USD");
  const labels = r.ticks.map((x) => formatCompact(x, { kind: "money", currency: "USD" }));
  assert.equal(new Set(labels).size, labels.length);
  assert.ok(r.domain[1] >= 123456);
  const small = niceMoneyTicks(0, 300, "USD");
  assert.ok(small.domain[1] >= 300);
});
t("computeDelta: n/a for zero/null/negative base, never Infinity", () => {
  for (const base of [0, null, undefined, -5, Number.NaN]) assert.equal(computeDelta(10, base as number).text, "n/a");
  assert.equal(computeDelta(112.3, 100).text, "+12.3%");
  assert.equal(computeDelta(96, 100).text, "-4%");
  assert.equal(computeDelta(100, 100).kind, "flat");
  assert.equal(computeDelta(100000, 1).text, ">999%");
  assert.equal(computeDelta(0, 50).text, "-100%");
});
t("ratioPercent", () => {
  assert.equal(ratioPercent(1, 3), 33.3);
  assert.equal(ratioPercent(1, 0), null);
});
t("formatBucket is calendar-exact (no tz shift)", () => {
  assert.equal(formatBucket("2026-03-01", "day"), "Mar 1");
  assert.equal(formatBucket("2026-03-01", "month", true), "March 2026");
});
console.log(`${n} passed`);

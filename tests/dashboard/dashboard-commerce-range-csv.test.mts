// Date-range presets/comparison (tenant tz) and table CSV export: pure, no DB.
// Run: npx tsx tests/dashboard/dashboard-commerce-range-csv.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { presetRange, comparisonRange, rangeToInstants, parseRangeParams, dayCount, isValidDayKey } from "../../lib/dashboard/date-range";
import { tableToCsv } from "../../lib/dashboard/table-export";

describe("date range", () => {
  const now = new Date("2026-03-01T23:30:00Z"); // already 2026-03-02 in Lagos? no: UTC+1 -> 00:30 Mar 2
  it("uses the tenant timezone for today", () => {
    assert.equal(presetRange("today", now, "UTC").to, "2026-03-01");
    assert.equal(presetRange("today", now, "Africa/Lagos").to, "2026-03-02");
  });
  it("presets span the right number of days", () => {
    assert.equal(dayCount(presetRange("7d", now, "UTC")), 7);
    assert.equal(dayCount(presetRange("30d", now, "UTC")), 30);
    assert.deepEqual(presetRange("last-month", now, "UTC"), { from: "2026-02-01", to: "2026-02-28" });
    assert.deepEqual(presetRange("last-month", new Date("2026-01-15T00:00:00Z"), "UTC"), { from: "2025-12-01", to: "2025-12-31" });
  });
  it("comparison periods", () => {
    const r = { from: "2026-03-01", to: "2026-03-10" };
    assert.deepEqual(comparisonRange(r, "previous"), { from: "2026-02-19", to: "2026-02-28" });
    assert.deepEqual(comparisonRange({ from: "2024-02-29", to: "2024-02-29" }, "year"), { from: "2023-02-28", to: "2023-02-28" });
    assert.equal(comparisonRange(r, "none"), null);
  });
  it("instants are half-open and tz aware", () => {
    const { start, end } = rangeToInstants({ from: "2026-03-02", to: "2026-03-02" }, "Africa/Lagos");
    assert.equal(start.toISOString(), "2026-03-01T23:00:00.000Z");
    assert.equal(end.getTime() - start.getTime(), 86_400_000);
  });
  it("parse falls back on bad input", () => {
    const sp = new URLSearchParams("from=2026-13-40&to=x");
    assert.equal(dayCount(parseRangeParams(sp, now, "UTC").range), 30);
    assert.equal(parseRangeParams(new URLSearchParams("from=2026-03-05&to=2026-03-01"), now, "UTC").range.to, "2026-03-01");
    assert.equal(isValidDayKey("2026-02-30"), false);
  });
});

describe("table csv", () => {
  it("quotes, neutralises formulas, keeps integers", () => {
    const csv = tableToCsv(["Name", "Total (minor)"], [['A, "B"', 150000], ["=SUM(1)", 0]]);
    assert.ok(csv.startsWith("\uFEFFName,Total (minor)\r\n"));
    assert.ok(csv.includes('"A, ""B""",150000'));
    assert.ok(csv.includes("'=SUM(1),0"));
  });
});

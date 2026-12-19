// Finance and Analytics CSV export equals the data the charts plot. Run: npx tsx tests/dashboard/dashboard-csv-export.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { revenueChartData, revenueCsv, topProductsCsv, trendChartData, trendCsv, funnelCsv, cohortCsv, minorToDecimal } from "../../lib/dashboard/chart-export";
import { currencyExponent } from "../../lib/dashboard/chart-math";

const parse = (csv: string) => csv.replace(/^\uFEFF/, "").trim().split("\r\n").map((l) => l.split(","));

describe("chart CSV export", () => {
  for (const currency of ["USD", "JPY", "KWD"]) {
    it(`revenue CSV equals the plotted series (${currency})`, () => {
      const series = [
        { bucket: "2026-11-14T00:00:00.000Z", revenue: 1234.5, orders: 3 },
        { bucket: "2026-11-15T00:00:00.000Z", revenue: 0, orders: 0 },
        { bucket: "2026-11-16T00:00:00.000Z", revenue: 19.99, orders: 1 },
      ];
      const chart = revenueChartData(series, currency);
      const rows = parse(revenueCsv(chart, "day", currency));
      assert.equal(rows.length, chart.length + 1);
      chart.forEach((c, i) => {
        const [day, rev, orders] = rows[i + 1];
        assert.equal(day, c.bucket.slice(0, 10));
        assert.equal(Math.round(Number(rev) * 10 ** currencyExponent(currency)), c.revenue);
        assert.equal(Number(orders), c.orders);
      });
      const sumCsv = rows.slice(1).reduce((a, r) => a + Math.round(Number(r[1]) * 10 ** currencyExponent(currency)), 0);
      assert.equal(sumCsv, chart.reduce((a, c) => a + c.revenue, 0));
    });
  }
  it("minorToDecimal is exact and exponent aware", () => {
    assert.equal(minorToDecimal(1999, "USD"), "19.99");
    assert.equal(minorToDecimal(1500, "JPY"), "1500");
    assert.equal(minorToDecimal(1234, "KWD"), "1.234");
  });
  it("product trend CSV equals the plotted lines", () => {
    const months = ["2026-09", "2026-10", "2026-11"];
    const series = [{ name: "Seed, premium", seriesMinor: [100, 250, 0] }, { name: "=Fert", seriesMinor: [5, 0, 1999] }];
    const data = trendChartData(months, series);
    const rows = parse(trendCsv(months, [series[0], { name: "Fert", seriesMinor: series[1].seriesMinor }], "USD").replace('"Seed, premium"', "Seed premium"));
    data.forEach((d, i) => {
      assert.equal(rows[i + 1][0], d.month);
      assert.equal(Math.round(Number(rows[i + 1][1]) * 100), d.p0);
      assert.equal(Math.round(Number(rows[i + 1][2]) * 100), d.p1);
    });
  });
  it("top products, funnel and cohort CSV carry every row; formula-looking names are neutralised", () => {
    const top = parse(topProductsCsv([{ name: "A", units: 4, revenue: 40.5, previousUnits: null }, { name: "B", units: 1, revenue: 9, previousUnits: 2 }], "USD"));
    assert.deepEqual(top[1], ["A", "4", "40.50", "new"]);
    assert.deepEqual(top[2], ["B", "1", "9.00", "2"]);
    assert.match(topProductsCsv([{ name: "=HYPERLINK()", units: 1, revenue: 1, previousUnits: 0 }], "USD"), /'=HYPERLINK\(\)/);
    assert.deepEqual(parse(funnelCsv([{ label: "Submitted", value: 5 }, { label: "Order", value: 1 }])).slice(1), [["Submitted", "5"], ["Order", "1"]]);
    const c = parse(cohortCsv([{ cohort: "2026-10", size: 7, cells: [100, 42.9, null] }]));
    assert.equal(c[1][0], "2026-10");
    assert.equal(c[1][2], "100");
    assert.equal(c[1][3], "42.9");
    assert.equal(c[1][4], "");
  });
});

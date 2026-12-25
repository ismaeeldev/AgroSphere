// COMMERCE batch 2: the numbers on the Products and Customers pages equal an independent calculation (integer minor units).
// Run: npx tsx tests/dashboard/dashboard-commerce-numbers.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stockValueMinor, priceTotalMinor, centsToMinor } from "../../lib/products/stock-value";
import { averageOrderMinor, ordersTotalMinor } from "../../lib/customers/metrics";
import { formatMoney, toMinor, fromMinor } from "../../lib/orders/money";
import { formatMinor as fieldFormat, moneyFormat, parseMinor } from "../../components/dashboard/ui/form-logic";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

// Independent calculation: parse the decimal STRING ("19.99") into cents with string arithmetic and BigInt, no floats.
function centsFromString(price: string): bigint {
  const [i, f = ""] = price.split(".");
  return BigInt(i) * 100n + BigInt((f + "00").slice(0, 2));
}

const CATALOG = [
  { price: "19.99", stock: 3, active: true, archived: false },
  { price: "0.10", stock: 7, active: true, archived: false },
  { price: "0.20", stock: 3, active: true, archived: false },
  { price: "1234.56", stock: 12, active: true, archived: false },
  { price: "45.50", stock: 0, active: true, archived: false },
  { price: "9.99", stock: 100, active: false, archived: false },
  { price: "5.00", stock: 5, active: false, archived: true },
];

describe("stock value", () => {
  it("equals the independent BigInt sum for active products (float 0.1 + 0.2 style drift cannot appear)", () => {
    const live = CATALOG.filter((p) => p.active && !p.archived);
    const expected = live.reduce((s, p) => s + centsFromString(p.price) * BigInt(p.stock), 0n);
    const got = stockValueMinor(live.map((p) => ({ price: Number(p.price), stock: p.stock, currency: "USD" })), "USD");
    assert.equal(BigInt(got), expected);
    assert.equal(expected, 5997n + 70n + 60n + 1481472n + 0n);
    assert.equal(formatMoney(fromMinor(got, "USD"), "USD"), "$14,875.99");
  });
  it("the server's cents string converts to the same minor units", () => {
    const live = CATALOG.filter((p) => p.active && !p.archived);
    const centsSql = live.reduce((s, p) => s + centsFromString(p.price) * BigInt(p.stock), 0n).toString(); // what SUM(ROUND(price*100)*stock)::text returns
    assert.equal(centsToMinor(centsSql, "USD"), Number(centsSql));
    assert.equal(centsToMinor("0", "USD"), 0);
    assert.equal(centsToMinor("not-a-number", "USD"), 0);
  });
  it("ignores other currencies and invalid stock", () => {
    assert.equal(stockValueMinor([{ price: 10, stock: 2, currency: "EUR" }, { price: 1, stock: 1, currency: "USD" }, { price: 5, stock: -3, currency: "USD" }, { price: 5, stock: Number.NaN, currency: "USD" }], "USD"), 100);
  });
  it("zero-decimal currencies stay whole numbers", () => {
    assert.equal(stockValueMinor([{ price: 1500, stock: 2, currency: "JPY" }], "JPY"), 3000);
    assert.equal(centsToMinor("300000", "JPY"), 3000);
  });
});

describe("price totals", () => {
  it("sum of unit prices in minor units equals the independent sum", () => {
    const expected = CATALOG.reduce((s, p) => s + centsFromString(p.price), 0n);
    assert.equal(BigInt(priceTotalMinor(CATALOG.map((p) => ({ price: Number(p.price), currency: "USD" })), "USD")), expected);
  });
  it("0.1 + 0.2 in major units is not 0.3 but in minor units it is exactly 30", () => {
    assert.notEqual(0.1 + 0.2, 0.3);
    assert.equal(priceTotalMinor([{ price: 0.1, currency: "USD" }, { price: 0.2, currency: "USD" }], "USD"), 30);
  });
});

describe("status counts reconcile", () => {
  it("all = active + inactive + archived, derived by the same predicates as the SQL tally", () => {
    const all = CATALOG.length;
    const active = CATALOG.filter((p) => !p.archived && p.active).length;
    const inactive = CATALOG.filter((p) => !p.archived && !p.active).length;
    const archived = CATALOG.filter((p) => p.archived).length;
    assert.equal(active + inactive + archived, all);
    const route = src("app/api/dashboard/products/route.ts");
    assert.match(route, /"archivedAt" IS NULL AND "isActive" = true/);
    assert.match(route, /"archivedAt" IS NULL AND "isActive" = false/);
    assert.match(route, /"archivedAt" IS NOT NULL/);
    assert.match(route, /AND "archivedAt" IS NULL AND "isActive" = true GROUP BY "currency"/); // stock value covers the same live set as the Active count
  });
});

describe("customers", () => {
  it("average order value is computed in minor units and rounded once", () => {
    assert.equal(averageOrderMinor(278, 4, "USD"), 6950);
    assert.equal(averageOrderMinor(182, 4, "USD"), 4550);
    assert.equal(averageOrderMinor(100, 3, "USD"), 3333); // 33.333.. -> 33.33
    assert.equal(averageOrderMinor(50, 0, "USD"), 0);
  });
  it("order totals add up in minor units", () => {
    const orders = [{ total: 19.99, currency: "USD" }, { total: 0.01, currency: "USD" }, { total: 70, currency: "USD" }, { total: 5, currency: "EUR" }];
    assert.equal(ordersTotalMinor(orders, "USD"), 9000);
    assert.equal(ordersTotalMinor(orders, "EUR"), 500);
  });
});

describe("product form price field", () => {
  const fmt = moneyFormat("en-US", 2);
  it("typed text round-trips through integer minor units to the API major-unit number exactly", () => {
    for (const [typed, minor, major] of [["19.99", 1999, 19.99], ["0.1", 10, 0.1], ["1,234.56", 123456, 1234.56], ["4.35", 435, 4.35]] as const) {
      assert.equal(parseMinor(typed, fmt), minor);
      assert.equal(fromMinor(minor, "USD"), major);
      assert.equal(toMinor(major, "USD"), minor);
    }
    assert.equal(fieldFormat(123456, fmt), "1,234.56");
  });
  it("more than 2 decimals or letters are rejected, never rounded", () => {
    assert.equal(parseMinor("1.999", fmt), null);
    assert.equal(parseMinor("12a", fmt), null);
  });
  it("form source builds the price from minor units and uses the kit fields", () => {
    const f = src("components/dashboard/products/ProductFormClient.tsx");
    assert.match(f, /price: fromMinor\(value\.priceMinor \?\? 0, value\.currency\)/);
    assert.match(f, /<CurrencyInput/);
    assert.match(f, /useFocusFirstInvalid/);
    assert.doesNotMatch(f, /type="number"/);
  });
});

describe("list standard", () => {
  it("Products and Customers lists have row actions, saved views, full-set CSV export and a clear-filters path", () => {
    for (const file of ["components/dashboard/products/ProductsListClient.tsx", "components/dashboard/customers/CustomersListClient.tsx"]) {
      const f = src(file);
      assert.match(f, /rowActions=\{rowActions\}/, file);
      assert.match(f, /<SavedViews/, file);
      assert.match(f, /exportAll=\{\{/, file);
      assert.match(f, /clearFilters/, file);
    }
  });
});

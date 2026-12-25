import { test } from "node:test";
import assert from "node:assert/strict";
import { taxReportCsv } from "../../lib/finance/tax-report";
test("F-1365 blended effective rate column", () => {
  const csv = taxReportCsv([
    { month: "2026-10", currency: "USD", orders: 2, net: 200, tax: 16, gross: 216, refundedGross: 0, refundedTax: 0, netOfRefundsTax: 16 },
    { month: "2026-11", currency: "USD", orders: 0, net: 0, tax: 0, gross: 0, refundedGross: 0, refundedTax: 0, netOfRefundsTax: 0 },
  ]).trim().split(/\r?\n/);
  assert.ok(csv[0].endsWith("Blended effective tax rate %"));
  assert.ok(csv[1].endsWith(",8.00"));
  assert.ok(csv[2].endsWith(","));
});

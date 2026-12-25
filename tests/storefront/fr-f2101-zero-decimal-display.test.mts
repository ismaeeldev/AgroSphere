// F-2101: money display in zero-decimal and two-decimal currencies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMoney, formatMinor } from "../../lib/orders/money";
test("zero-decimal currencies show no fractional digits and USD shows two", () => {
  assert.doesNotMatch(formatMoney(15000, "UGX"), /[.,]\d{2}$/);
  assert.doesNotMatch(formatMoney(1500, "JPY"), /\.\d/);
  assert.match(formatMoney(12.5, "USD"), /12\.50/);
  assert.doesNotMatch(formatMinor(1500, "JPY"), /\.\d/);
  assert.match(formatMinor(1250, "USD"), /12\.50/);
});

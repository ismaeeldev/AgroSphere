// F-1416: an edit never silently re-labels a stored price with the store currency.
import { test } from "node:test";
import assert from "node:assert/strict";
import { storedCurrencyMismatchError } from "../../lib/product-validation";

test("matching or unknown currencies are not an error", () => {
  assert.equal(storedCurrencyMismatchError("USD", "USD"), null);
  assert.equal(storedCurrencyMismatchError(" usd ", "USD"), null);
  assert.equal(storedCurrencyMismatchError(null, "USD"), null);
  assert.equal(storedCurrencyMismatchError("EUR", undefined), null);
});

test("a stored currency that differs from the store is refused with a clear message", () => {
  const msg = storedCurrencyMismatchError("EUR", "usd");
  assert.ok(msg && /priced in EUR/.test(msg) && /sells in USD/.test(msg) && /not saved/.test(msg));
});

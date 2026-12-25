// F-3600: money and legal settings record before/after values in the audit log (pure helper; the routes call it inside the same transaction as the update, F-3601).
// Run: npx tsx --test tests/checkout-payments/fr-f3600-field-changes.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fieldChanges } from "../../lib/audit/field-changes";

test("F-3600: a changed tax ID is recorded with both values", () => {
  const c = fieldChanges({ taxId: "GST-111", legalName: "Acme" }, { taxId: "GST-999", legalName: "Acme" });
  assert.deepEqual(c, { taxId: { from: "GST-111", to: "GST-999" } });
});

test("F-3600: unchanged fields and null/undefined before-values are handled", () => {
  assert.deepEqual(fieldChanges({ supportEmail: null }, { supportEmail: null }), {});
  assert.deepEqual(fieldChanges({}, { supportEmail: "help@x.test" }), { supportEmail: { from: null, to: "help@x.test" } });
  assert.deepEqual(fieldChanges({ returnWindowDays: 14 }, { returnWindowDays: 14 }), {});
});

test("F-3600: dates and decimals compare by value", () => {
  const d1 = new Date("2026-01-01T00:00:00Z");
  const c = fieldChanges({ dealerLicenceExpiry: d1, minimumOrderAmount: { toString: () => "10.00" } }, { dealerLicenceExpiry: new Date("2026-02-01T00:00:00Z"), minimumOrderAmount: "10.00" });
  assert.deepEqual(Object.keys(c), ["dealerLicenceExpiry"]);
  assert.equal(c.dealerLicenceExpiry.from, "2026-01-01T00:00:00.000Z");
});

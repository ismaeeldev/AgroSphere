// F-2112: CSV prices from common spreadsheet locales are normalised; ambiguous or junk values still fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeCsvPrice, prepareRow } from "../../lib/product-import/row-validate";
import { RowFailure } from "../../lib/product-import/failures";

const ctx = { categoryByName: new Map([["seeds", "cat1"]]), categoryIds: new Set(["cat1"]), defaultCurrency: "PKR" };
const row = (price: string) =>
  ({ name: "Maize seed", description: "word ".repeat(25), category: "Seeds", price, currency: "", stock: "5", sku: "", roleTag: "", regulatoryClass: "", isActive: "", requiresApplicatorCredential: "", imageUrls: "https://example.com/a.jpg", labelDocumentUrl: "" }) as never;

test("normalizeCsvPrice maps common locale formats to plain decimals", () => {
  assert.equal(normalizeCsvPrice("1,250.00"), "1250.00");
  assert.equal(normalizeCsvPrice("1 500"), "1500");
  assert.equal(normalizeCsvPrice("1 500.50"), "1500.50");
  assert.equal(normalizeCsvPrice("1.250,00"), "1250.00");
  assert.equal(normalizeCsvPrice("12,50"), "12.50");
  assert.equal(normalizeCsvPrice("12.5"), "12.5");
  assert.equal(normalizeCsvPrice("abc"), "abc", "junk is left alone and fails the strict check");
});

test("a row with a thousands separator imports as the plain number", () => {
  assert.equal(prepareRow(row("1,250.00"), ctx).draft.price, 1250);
  assert.equal(prepareRow(row("12,50"), ctx).draft.price, 12.5);
});

test("unparseable prices still fail the row", () => {
  assert.throws(() => prepareRow(row("12.50.00"), ctx), (e) => e instanceof RowFailure);
  assert.throws(() => prepareRow(row("free"), ctx), (e) => e instanceof RowFailure);
});

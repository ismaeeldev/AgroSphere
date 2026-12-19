// F-2111: a CSV row whose currency differs from the store currency fails instead of being silently relabelled.
import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareRow } from "../../lib/product-import/row-validate";
import { RowFailure } from "../../lib/product-import/failures";

const ctx = { categoryByName: new Map([["seeds", "cat1"]]), categoryIds: new Set(["cat1"]), defaultCurrency: "PKR" };
const row = (currency: string) =>
  ({ name: "Maize seed", description: "word ".repeat(25), category: "Seeds", price: "12", currency, stock: "5", sku: "", roleTag: "", regulatoryClass: "", isActive: "", requiresApplicatorCredential: "", imageUrls: "https://example.com/a.jpg", labelDocumentUrl: "" }) as never;

test("differing currency fails the row; matching or blank passes", () => {
  assert.throws(() => prepareRow(row("USD"), ctx), (e) => e instanceof RowFailure && /does not match/.test(e.message));
  assert.equal(prepareRow(row("pkr"), ctx).draft.currency, "PKR");
  assert.equal(prepareRow(row(""), ctx).draft.currency, "PKR");
});

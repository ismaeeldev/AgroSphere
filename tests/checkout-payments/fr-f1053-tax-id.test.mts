import test from "node:test";
import assert from "node:assert/strict";
import { taxIdError, normaliseTaxId } from "../../lib/tax-id.ts";

test("F-1053 tax id validation", () => {
  assert.equal(taxIdError(""), null);
  assert.equal(taxIdError("27ABCDE1234F1Z5"), null);
  assert.match(taxIdError("27ABCDE1234F1X5") ?? "", /GSTIN/);
  assert.equal(taxIdError("DE 123456789"), null);
  assert.ok(taxIdError("abc"));
  assert.ok(taxIdError("ABCDEFGH"), "needs a digit");
  assert.ok(taxIdError("12345<script>"));
  assert.equal(normaliseTaxId("  DE   123456789 "), "DE 123456789");
});

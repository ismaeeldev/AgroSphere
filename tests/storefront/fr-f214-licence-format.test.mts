// F-214: licence references must look like a licence number (format only; staff verify genuineness - F-1378).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { licenceFormatProblem } from "../../lib/checkout/licence-format";
test("rejects junk, accepts plausible licence numbers", () => {
  for (const bad of ["x", "abc", "ABCDEFG", "1111", "aaaa1".slice(0, 0), "<script>1234", "LIC;DROP 1"]) assert.ok(licenceFormatProblem(bad), bad);
  for (const ok of ["LIC-123456", "PA/2024/00123", "12345", "RUP 0042-7", "A1B2"]) assert.equal(licenceFormatProblem(ok), null, ok);
});
test("checkout applies it only to restricted carts", () => {
  const s = readFileSync(new URL("../../app/api/storefront/checkout/create-session/route.ts", import.meta.url), "utf8");
  assert.ok(s.indexOf("licenceFormatProblem(licenseRaw)") > s.indexOf("restrictedIds.length > 0"));
});

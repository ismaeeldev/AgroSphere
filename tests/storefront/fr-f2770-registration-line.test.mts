// F-2770: the store's registration number and tax ID are shown in the storefront footer (one line, only when on file).
// Runs the real helper, and checks the footer renders the line from the chrome data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { storeRegistrationLine } from "../../lib/store-policies/dealer-licence";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("line shows registration number and tax ID when on file", () => {
  assert.equal(storeRegistrationLine({ registrationNumber: " REG-77 ", taxId: "GB123" }), "Registration no. REG-77 · Tax ID GB123");
  assert.equal(storeRegistrationLine({ registrationNumber: null, taxId: "GB123" }), "Tax ID GB123");
  assert.equal(storeRegistrationLine({ registrationNumber: "REG-77", taxId: "  " }), "Registration no. REG-77");
});

test("nothing is shown when neither is on file", () => {
  assert.equal(storeRegistrationLine({ registrationNumber: null, taxId: null }), null);
  assert.equal(storeRegistrationLine({ registrationNumber: "  ", taxId: "" }), null);
});

test("chrome data, layout and footer carry the line", () => {
  assert.ok(read("../../lib/storefront/chrome-data.ts").includes("storeRegistrationLine("));
  assert.ok(read("../../app/(storefront)/layout.tsx").includes("registrationLine={chrome.registrationLine}"));
  assert.ok(read("../../components/storefront/layout/StorefrontFooter.tsx").includes('data-testid="footer-registration"'));
});

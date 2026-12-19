// F-1009: checkout is pre-filled from the customer's last licence while it is valid; an expired or missing one is never offered.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { usableLicence } from "../../lib/checkout/last-licence";
test("what is offered", () => {
  const now = new Date("2026-06-15T00:00:00Z");
  assert.equal(usableLicence(null, now), null);
  assert.equal(usableLicence({ applicatorCredentialRef: null, applicatorLicenceIssuer: null, applicatorLicenceExpiry: null }, now), null);
  assert.deepEqual(usableLicence({ applicatorCredentialRef: "AL-2024-0099", applicatorLicenceIssuer: "Dept of Agriculture", applicatorLicenceExpiry: new Date("2027-01-01") }, now), { ref: "AL-2024-0099", issuer: "Dept of Agriculture", expiry: "2027-01-01" });
  assert.equal(usableLicence({ applicatorCredentialRef: "AL-OLD-1", applicatorLicenceIssuer: null, applicatorLicenceExpiry: new Date("2026-06-14") }, now), null, "expired: never offered again");
  assert.deepEqual(usableLicence({ applicatorCredentialRef: "AL-NOEXP-1", applicatorLicenceIssuer: null, applicatorLicenceExpiry: null }, now), { ref: "AL-NOEXP-1", issuer: "", expiry: "" });
});
test("wired into the checkout page and form", () => {
  assert.ok(readFileSync(new URL("../../app/(storefront)/checkout/page.tsx", import.meta.url), "utf8").includes("readRememberedLicence(tenantId, customer.id)"));
  const v = readFileSync(new URL("../../components/storefront/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.ok(v.includes("useState(rememberedLicence?.ref ?? \"\")") && v.includes("useState(rememberedLicence?.expiry ?? \"\")"));
});

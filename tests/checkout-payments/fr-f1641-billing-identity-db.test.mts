// F-1641: the tenant's legal entity reaches the Stripe customer (name + invoice custom fields).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { stripeCustomerFieldsFor, CUSTOM_FIELD_VALUE_MAX } = await import("../../lib/billing/billing-identity");
const { syncBillingIdentityToStripe } = await import("../../lib/billing/billing-identity");
test("fields", () => {
  const f = stripeCustomerFieldsFor("Green Farm", { legalName: "Green Farm Supplies Pty Ltd", legalAddress: "12 Orchard Road\nSpringfield 4000", taxId: "ABN 12 345 678 901" });
  assert.deepEqual(f, { name: "Green Farm Supplies Pty Ltd", custom_fields: [{ name: "Tax ID", value: "ABN 12 345 678 901" }, { name: "Registered address", value: "12 Orchard Road, Springfield 4000" }] });
  const empty = stripeCustomerFieldsFor("Green Farm", { legalName: " ", legalAddress: null, taxId: "" });
  assert.deepEqual(empty, { name: "Green Farm", custom_fields: [] });
  assert.equal(stripeCustomerFieldsFor("x", { legalName: null, legalAddress: "a".repeat(500), taxId: null }).custom_fields[0].value.length, CUSTOM_FIELD_VALUE_MAX);
});
test("settings save triggers a best-effort sync", () => {
  const r = readFileSync(new URL("../../app/api/dashboard/settings/policies/route.ts", import.meta.url), "utf8");
  assert.ok(r.includes("void syncBillingIdentityToStripe(guard.tenantId).catch("));
  void syncBillingIdentityToStripe;
});

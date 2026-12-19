// F-1046: a typo such as "Keny" cannot be submitted as the shipping country; real names and ISO codes pass; the list for the checkout suggestions exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { shippingAddressSchema } from "../../lib/checkout/shared";
import { countryNames } from "../../lib/checkout/country";
const base = { fullName: "Jo", phone: "+254700000000", line1: "Farm Rd", city: "Nakuru" };
test("country must be real", () => {
  assert.equal(shippingAddressSchema.safeParse({ ...base, country: "Keny" }).success, false);
  assert.equal(shippingAddressSchema.safeParse({ ...base, country: "Atlantis" }).success, false);
  for (const c of ["Kenya", "ke", "KE", " United States ", "uk", "India"]) assert.equal(shippingAddressSchema.safeParse({ ...base, country: c }).success, true, c);
  const r = shippingAddressSchema.safeParse({ ...base, country: "Keny" });
  assert.ok(!r.success && r.error.issues.some((i) => i.message === "Choose your country from the list."));
  const names = countryNames();
  assert.ok(names.length > 150 && names.includes("Kenya") && names.includes("India"));
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
});

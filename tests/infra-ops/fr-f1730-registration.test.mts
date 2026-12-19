// F-1730/F-1314: registration number and regulatory attributes (pure + static).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registrationRequiredError } from "../../lib/product-validation";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("a new restricted-use product needs registration number and country; general-use does not", () => {
  assert.ok(registrationRequiredError({ regulatoryClass: "restricted_use", registrationNumber: null, registrationCountry: null }));
  assert.ok(registrationRequiredError({ regulatoryClass: "restricted_use", registrationNumber: "R-1", registrationCountry: null }));
  assert.equal(registrationRequiredError({ regulatoryClass: "restricted_use", registrationNumber: "R-1", registrationCountry: "KE" }), null);
  assert.equal(registrationRequiredError({ regulatoryClass: "general_use", registrationNumber: null, registrationCountry: null }), null);
});
test("create enforces it, edit does not lock legacy products, page and form show it", () => {
  assert.ok(read("../../app/api/dashboard/products/route.ts").includes("registrationRequiredError(input)"));
  assert.ok(!read("../../app/api/dashboard/products/[id]/route.ts").includes("registrationRequiredError"));
  assert.ok(read("../../app/(storefront)/products/[id]/page.tsx").includes("Registration number"));
  assert.ok(read("../../components/dashboard/products/ProductFormClient.tsx").includes("Registration number"));
  assert.ok(read("../../lib/product-create.ts").includes("registrationNumber: input.registrationNumber"));
});

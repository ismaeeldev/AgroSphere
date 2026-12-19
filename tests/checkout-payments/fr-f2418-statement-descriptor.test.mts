// F-2418: the card statement shows the store (suffix), within Stripe's rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { statementDescriptorSuffix } from "../../lib/checkout/take-rate";
test("suffix rules", () => {
  assert.equal(statementDescriptorSuffix("Green Valley Agro"), "GREEN VALLEY AGRO");
  assert.equal(statementDescriptorSuffix("Café d'Élite *Seeds* & Co <b>"), "CAFE D ELITE SEEDS CO");
  assert.equal(statementDescriptorSuffix("Green Valley Agro Chemicals Trading Company").length <= 22, true);
  assert.equal(statementDescriptorSuffix("12345"), undefined, "must contain a letter");
  assert.equal(statementDescriptorSuffix("!!"), undefined);
  assert.equal(statementDescriptorSuffix("किसान"), undefined, "non-latin only -> platform descriptor alone");
});
test("builder passes it on the PaymentIntent", () => {
  const t = readFileSync(new URL("../../lib/checkout/take-rate.ts", import.meta.url), "utf8");
  assert.ok(t.includes("statement_descriptor_suffix: statementDescriptorSuffix(input.storeName)"));
  assert.ok(readFileSync(new URL("../../lib/checkout/stripe-session.ts", import.meta.url), "utf8").includes("storeName: tenant.name"));
});

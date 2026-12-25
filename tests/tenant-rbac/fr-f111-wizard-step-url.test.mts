// F-111: wizard step in URL; never skip past missing data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstIncompleteStep, parseStepParam, resolveStep } from "../../lib/signup/wizard-step";
const full = { companyName: "Acme Ltd", desiredSubdomain: "acme", ownerName: "Jo", ownerEmail: "jo@x.com", businessCategory: "retail", businessRegistrationNumber: "REG-1234" };
test("step helpers", () => {
  assert.equal(parseStepParam("3"), 3);
  for (const bad of [null, "", "0", "5", "abc", "3x", "-1"]) assert.equal(parseStepParam(bad), null);
  assert.equal(firstIncompleteStep({}), 1);
  assert.equal(firstIncompleteStep({ companyName: "Acme", desiredSubdomain: "acme" }), 2);
  assert.equal(firstIncompleteStep({ ...full, businessCategory: "" }), 3);
  assert.equal(firstIncompleteStep(full), 4);
  assert.equal(resolveStep(3, full), 3);
  assert.equal(resolveStep(4, { companyName: "Acme", desiredSubdomain: "acme" }), 2);
  assert.equal(resolveStep(null, full), 1);
});

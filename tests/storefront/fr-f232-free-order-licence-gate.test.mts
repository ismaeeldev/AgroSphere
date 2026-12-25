// F-232: the applicator-licence gate sits in the route BEFORE the checkout service, so a 100%-discounted (free) order on a restricted product is gated too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("licence gate precedes order creation, independent of price", () => {
  const s = readFileSync(new URL("../../app/api/storefront/checkout/create-session/route.ts", import.meta.url), "utf8");
  const gate = s.indexOf("applicator_credential_required");
  const create = s.indexOf("await createTenantCheckoutSession(");
  assert.ok(gate > 0 && create > gate, "gate must come before the service call");
  const between = s.slice(gate, create);
  assert.ok(!/total\s*[=<>]|isFree|zero/i.test(s.slice(s.indexOf("restrictedIds.length > 0"), gate)), "gate must not depend on the price");
  assert.ok(between.length > 0);
});

// F-811: on real production the demo owner never uses the published password.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoOwnerPassword, DEMO_PASSWORD } from "../../lib/demo/constants";
const prod = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production" };
test("owner password", () => {
  assert.equal(demoOwnerPassword({}), DEMO_PASSWORD, "local/CI keeps the constant");
  assert.equal(demoOwnerPassword({ ...prod, NEXT_PUBLIC_IS_STAGING: "true" }), DEMO_PASSWORD, "staging keeps the constant");
  assert.equal(demoOwnerPassword({ ...prod, DEMO_OWNER_PASSWORD: "a-strong-secret-123" }), "a-strong-secret-123");
  const p = demoOwnerPassword(prod, () => "RANDOM-X");
  assert.equal(p, "RANDOM-X", "production without the secret: random, owner sign-in effectively off");
  assert.notEqual(p, DEMO_PASSWORD);
  assert.equal(demoOwnerPassword({ ...prod, DEMO_OWNER_PASSWORD: "short" }, () => "RANDOM-Y"), "RANDOM-Y", "a too-short secret is ignored");
});

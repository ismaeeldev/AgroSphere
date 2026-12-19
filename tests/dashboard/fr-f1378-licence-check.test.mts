// F-1378 (pure/static): a licence-bearing order cannot go to processing until staff record the check; the check is idempotent and audited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { licenceCheckRequired } from "../../lib/orders/licence-check";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("check required only for licence-bearing, unverified orders", () => {
  assert.equal(licenceCheckRequired({ applicatorCredentialRef: "LIC-1", credentialVerifiedAt: null }), true);
  assert.equal(licenceCheckRequired({ applicatorCredentialRef: "LIC-1", credentialVerifiedAt: new Date() }), false);
  assert.equal(licenceCheckRequired({ applicatorCredentialRef: null, credentialVerifiedAt: null }), false);
  assert.equal(licenceCheckRequired({ applicatorCredentialRef: "  ", credentialVerifiedAt: null }), false);
});
test("transition route blocks processing; verify route is CSRF-wrapped, idempotent, audited; UI offers the action", () => {
  const t = read("../../app/api/dashboard/orders/[id]/transition/route.ts");
  assert.ok(t.includes('toStatus === "processing"') && t.includes("licence_unverified"));
  const v = read("../../app/api/dashboard/orders/[id]/verify-licence/route.ts");
  assert.ok(v.includes("withCsrfCheck") && v.includes("credentialVerifiedAt: null") && v.includes("ORDER_LICENCE_VERIFIED") && v.includes("guardOrdersRoute"));
  assert.ok(read("../../components/dashboard/orders/OrderDetailClient.tsx").includes("Mark licence verified"));
});

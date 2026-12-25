// Customer signup isolation regressions. Run: npx tsx tests/tenant-rbac/customer-signup-isolation.test.mts
// Static part always runs. The live part runs only when QA_TENANT_A / QA_TENANT_B (throwaway subdomains) are set and the dev
// server is reachable: same email on two stores yields independent accounts, a duplicate returns the fresh-signup body.
import assert from "node:assert/strict";
import fs from "node:fs";
import { normalizeEmail } from "../../lib/storefront/customer-api";

// The duplicate-email response is byte-identical to a fresh signup, so the confirmation screen must not claim a new account
// or that the visitor is signed in (a duplicate sets no session).
const page = fs.readFileSync("app/(storefront)/signup/page.tsx", "utf8");
assert.ok(!/You are already signed in/.test(page), "signup confirmation must not claim the visitor is signed in");
assert.match(page, /If this is a new account/, "confirmation copy is conditional on the account being new");
const route = fs.readFileSync("app/api/customer/signup/route.ts", "utf8");
assert.match(route, /tenantId, subdomain\b/, "tenant comes from the subdomain resolver");
assert.ok(!/body\??\.tenantId/.test(route), "tenantId is never read from the request body");

// Normalisation: case, surrounding whitespace and fullwidth forms collapse; plus-addressing stays distinct.
assert.equal(normalizeEmail("  Foo@Example.TEST "), "foo@example.test");
assert.equal(normalizeEmail("foo+x@example.test"), "foo+x@example.test");
assert.notEqual(normalizeEmail("foo+x@example.test"), normalizeEmail("foo@example.test"));
assert.equal(normalizeEmail("a\u0000b@example.test"), null);

const A = process.env.QA_TENANT_A, B = process.env.QA_TENANT_B;
if (A && B) {
  const base = (s: string) => `http://${s}.localhost:3000`;
  const post = (s: string, path: string, body: unknown) =>
    fetch(base(s) + path, { method: "POST", headers: { "content-type": "application/json", origin: base(s) }, body: JSON.stringify(body) });
  const email = `iso.${Date.now().toString(36)}@example.test`;
  const [ra, rb] = [await post(A, "/api/customer/signup", { name: "A", email, password: "Alpha-pass-111" }), await post(B, "/api/customer/signup", { name: "B", email, password: "Bravo-pass-222" })];
  assert.equal(ra.status, 200); assert.equal(rb.status, 200);
  assert.equal((await ra.json()).status, "verification_sent"); assert.equal((await rb.json()).status, "verification_sent");
  const dup = await post(A, "/api/customer/signup", { name: "M", email, password: "Mallory-pass-9" });
  assert.equal(dup.status, 200); assert.equal((await dup.json()).status, "verification_sent");
  assert.equal((await post(B, "/api/customer/login", { email, password: "Alpha-pass-111" })).status, 401, "A's password must not work on B");
  assert.equal((await post(A, "/api/customer/login", { email, password: "Mallory-pass-9" })).status, 401, "a duplicate signup must not set the password");
  console.log("live isolation checks passed");
}
console.log("customer-signup-isolation: ok");

// F-1668: store country parses to ISO-2, drives the Stripe Connect country (env default is only the fallback), and locks after Connect exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePolicyInput } from "../../lib/store-policies/shared";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("parse", () => {
  const ok = (c: unknown) => { const r = parsePolicyInput({ country: c }); assert.ok(r.ok, JSON.stringify(r)); return r.ok ? r.data.country : "x"; };
  assert.equal(ok("Kenya"), "KE");
  assert.equal(ok("ke"), "KE");
  assert.equal(ok(" United States "), "US");
  assert.equal(ok(""), null);
  assert.equal(ok(undefined), null);
  const bad = parsePolicyInput({ country: "Atlantis" });
  assert.equal(bad.ok, false);
  assert.equal(!bad.ok && bad.field, "country");
});
test("connect country precedence + route lock (source)", async () => {
  process.env.AUTH_SECRET ||= "x";
  const { accountCountry } = await import("../../lib/stripe/connect");
  assert.equal(accountCountry("KE", { STRIPE_CONNECT_DEFAULT_COUNTRY: "US" } as never), "KE", "the store's country wins");
  assert.equal(accountCountry(null, { STRIPE_CONNECT_DEFAULT_COUNTRY: "US" } as never), "US", "env default only as fallback");
  assert.equal(accountCountry(null, {} as never), undefined);
  assert.equal(accountCountry("xx", { STRIPE_CONNECT_DEFAULT_COUNTRY: "GB" } as never), "GB", "an invalid stored value is ignored");
  const r = readFileSync(new URL("../../app/api/dashboard/settings/policies/route.ts", import.meta.url), "utf8");
  assert.ok(r.includes("country_locked") && r.includes("stripeConnectAccountId"));
});
test("a Connect account is created for the store's country", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { ensureConnectAccount } = await import("../../lib/stripe/connect");
  const run = Date.now().toString(36);
  const id = await createTenant(`f1668-${run}`, "standard", `F1668 ${run}`);
  try {
    await prisma.tenant.update({ where: { id }, data: { country: "KE", ownerEmail: `o-${run}@f1668.invalid`, stripeConnectAccountId: null, stripeConnectAccountIdHash: null } });
    let seen: { identity?: { country?: string } } | null = null; let key = "";
    const fake = { accounts: {}, accountLinks: {}, v2: { core: { accounts: { create: async (p: { identity?: { country?: string } }, o: { idempotencyKey: string }) => { seen = p; key = o.idempotencyKey; return { id: "acct_f1668" }; } } } } } as never;
    await ensureConnectAccount(id, { stripe: fake });
    assert.equal((seen as { identity?: { country?: string } } | null)?.identity?.country, "ke");
    assert.ok(key.endsWith("-KE"));
  } finally { await purgeTenant(id).catch(() => undefined); }
});

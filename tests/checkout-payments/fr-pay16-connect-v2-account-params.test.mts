// PAY-16: Stripe rejects v1 accounts.create for new Connect platforms ("platform as losses collector" -> use Accounts v2).
// The app now creates accounts through v2 with the SAME business model: platform collects fees and bears losses, Express dashboard,
// merchant (card_payments, needed for on_behalf_of) + recipient (transfers) configurations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildV2AccountParams, CONNECT_ACCOUNT_CREATE_API_VERSION } from "../../lib/stripe/connect";

test("v2 account params keep the platform-fees / platform-losses Express model", () => {
  const p = buildV2AccountParams({ email: "o@x.test", name: "Shop", tenantId: "t1", country: "KE", currency: "kes" }) as any;
  assert.equal(p.dashboard, "express");
  assert.deepEqual(p.defaults.responsibilities, { fees_collector: "application", losses_collector: "application" });
  assert.equal(p.defaults.currency, "kes");
  assert.equal(p.identity.country, "ke");
  assert.equal(p.contact_email, "o@x.test");
  assert.equal(p.metadata.tenantId, "t1");
  assert.deepEqual(p.configuration.merchant.capabilities.card_payments, { requested: true });
  assert.deepEqual(p.configuration.recipient.capabilities.stripe_balance.stripe_transfers, { requested: true });
});
test("optional fields are omitted, never sent as undefined/null", () => {
  const p = buildV2AccountParams({ email: null, name: "Shop", tenantId: "t1", currency: null }) as any;
  assert.equal("contact_email" in p, false);
  assert.equal("identity" in p, false);
  assert.equal("currency" in p.defaults, false);
});
test("account creation is pinned to the API version Stripe accepts for platform-bears-losses", () => {
  assert.equal(CONNECT_ACCOUNT_CREATE_API_VERSION, "2026-01-28.clover");
});

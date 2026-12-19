// F-1673: a restricted-use product cannot go live while the store cannot take charges or pay out.
// Runs the real guard against a fake transaction client (no database).
import { test } from "node:test";
import assert from "node:assert/strict";
import { assertRestrictedActivationAllowed, RESTRICTED_CONNECT_MESSAGE } from "../../lib/regulatory-review";

function tx(tenant: Record<string, unknown>) {
  return { tenant: { findUnique: async () => tenant } } as never;
}
const base = {
  regulatoryReviewStatus: "approved",
  dealerLicenceNo: "DL-123",
  dealerLicenceExpiry: new Date(Date.now() + 365 * 24 * 3600 * 1000),
  isDemo: false,
  stripeOnboardingComplete: true,
  stripeDisabledReason: null,
};

test("restricted product goes live only when Stripe onboarding is complete and not restricted", async () => {
  await assert.doesNotReject(assertRestrictedActivationAllowed(tx(base), "t1", "restricted_use", true));
  await assert.rejects(
    assertRestrictedActivationAllowed(tx({ ...base, stripeOnboardingComplete: false }), "t1", "restricted_use", true),
    (e: Error & { code?: string }) => e.message === RESTRICTED_CONNECT_MESSAGE,
  );
  await assert.rejects(
    assertRestrictedActivationAllowed(tx({ ...base, stripeDisabledReason: "requirements.past_due" }), "t1", "restricted_use", true),
    (e: Error) => e.message === RESTRICTED_CONNECT_MESSAGE,
  );
});

test("general products, inactive products and the demo tenant are not affected", async () => {
  await assert.doesNotReject(assertRestrictedActivationAllowed(tx({ ...base, stripeOnboardingComplete: false }), "t1", "general_use", true));
  await assert.doesNotReject(assertRestrictedActivationAllowed(tx({ ...base, stripeOnboardingComplete: false }), "t1", "restricted_use", false));
  await assert.doesNotReject(assertRestrictedActivationAllowed(tx({ ...base, stripeOnboardingComplete: false, isDemo: true }), "t1", "restricted_use", true));
});

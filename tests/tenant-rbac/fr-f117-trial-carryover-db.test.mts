// F-117: subscribing during the trial keeps the remaining trial days (trial_end), and a subscription still in its trial is not counted as MRR.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { trialEndForCheckout } = await import("../../lib/billing/subscription-checkout");
const now = new Date("2026-11-22T00:00:00Z");
test("trial_end rules", () => {
  assert.equal(trialEndForCheckout(null, now), undefined);
  assert.equal(trialEndForCheckout(new Date("2026-11-23T00:00:00Z"), now), undefined, "less than 48 h left: the first invoice is due now");
  assert.equal(trialEndForCheckout(new Date("2026-11-30T00:00:00Z"), now), Math.floor(new Date("2026-11-30T00:00:00Z").getTime() / 1000));
  assert.equal(trialEndForCheckout(new Date("2030-01-01T00:00:00Z"), now), undefined, "absurdly far: ignored");
  assert.equal(trialEndForCheckout(new Date("2026-11-01T00:00:00Z"), now), undefined, "trial already over");
});
test("checkout passes it; MRR excludes trialing subscriptions", () => {
  const c = readFileSync(new URL("../../lib/billing/subscription-checkout.ts", import.meta.url), "utf8");
  assert.ok(c.includes("trial_end: trialEndForCheckout(t.trialEndsAt)"));
  for (const f of ["../../lib/billing/platform-mrr.ts", "../../lib/billing/mrr-snapshot.ts"]) assert.ok(readFileSync(new URL(f, import.meta.url), "utf8").includes("IS DISTINCT FROM 'trialing'"), f);
});

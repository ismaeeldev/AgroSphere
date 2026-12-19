// F-118 regression: one tenant must never end up with two paid platform subscriptions.
// Run: npx tsx tests/checkout-payments/fr-f118-double-subscription.test.mts
import { readFileSync } from "node:fs";
import { pickLiveSubscription } from "../../lib/billing/subscription-checkout";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("no subscriptions -> nothing live", pickLiveSubscription([]) === null);
check("only canceled/expired -> nothing live (a new checkout is allowed)", pickLiveSubscription([{ id: "s1", status: "canceled" }, { id: "s2", status: "incomplete_expired" }]) === null);
check("active subscription is live", pickLiveSubscription([{ id: "s1", status: "canceled" }, { id: "s2", status: "active" }]) === "s2");
check("trialing is live", pickLiveSubscription([{ id: "s3", status: "trialing" }]) === "s3");
check("past_due is live (do not open a second checkout)", pickLiveSubscription([{ id: "s4", status: "past_due" }]) === "s4");
check("incomplete (payment in progress) is live", pickLiveSubscription([{ id: "s5", status: "incomplete" }]) === "s5");

const src = readFileSync("lib/billing/subscription-checkout.ts", "utf8");
check("checkout asks Stripe for existing subscriptions before creating a session", src.indexOf("subscriptions.list") > 0 && src.indexOf("subscriptions.list") < src.indexOf("checkout.sessions.create"));
check("checkout session uses an idempotency key", /idempotencyKey: `sub-checkout:/.test(src));
check("an adopted live subscription is stored first-write-wins", /stripeSubscriptionId: null \}, data: \{ stripeSubscriptionId: liveId/.test(src));
check("a duplicate paid subscription is cancelled by the webhook", /subscriptions\.cancel\(subId/.test(src));
check("the original subscription is never overwritten", /stored\?\.stripeSubscriptionId && stored\.stripeSubscriptionId !== subId/.test(src));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

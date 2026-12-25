// F-3906: the dunning e-mail links to the store's own Billing page. Pure builders only (no e-mail is sent).
import { test } from "node:test";
import assert from "node:assert/strict";
const { dunningReminderEmail, billingPageUrl, subscriptionEndedEmail } = await import("../../lib/notifications/platform-billing");

test("the billing URL is on the store's own host", () => {
  assert.match(billingPageUrl("greenfarm"), /^https?:\/\/greenfarm\.[^/]+\/dashboard\/billing$/);
});

test("the dunning e-mail carries the link", () => {
  const url = billingPageUrl("greenfarm");
  const e = dunningReminderEmail({ to: "o@example.com", tenantName: "Green Farm", amountDueMinor: 9900, currency: "usd", graceDaysLeft: 3, billingUrl: url });
  assert.ok(e.html.includes(`href="${url}"`));
  const plain = dunningReminderEmail({ to: "o@example.com", tenantName: "Green Farm", amountDueMinor: 9900, currency: "usd", graceDaysLeft: 3 });
  assert.ok(!plain.html.includes("Open your billing page"));
});

test("the subscription-ended e-mail names the billing page", () => {
  const e = subscriptionEndedEmail({ to: "o@example.com", tenantName: "Green Farm", billingUrl: "https://greenfarm.example/dashboard/billing", cancelledByOwner: true });
  assert.match(e.html, /dashboard\/billing/);
});

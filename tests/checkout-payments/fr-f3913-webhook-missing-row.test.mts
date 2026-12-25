// F-3913 regression: the Stripe webhook worker must not stamp processedAt when the stored event row is missing.
// It throws instead, so Inngest retries and the onFailure alert fires; the mark-processed step comes after the throw.
// Run: npx tsx tests/checkout-payments/fr-f3913-webhook-missing-row.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const src = readFileSync("lib/inngest/functions/stripe-webhook.ts", "utf8");
const branchStart = src.indexOf("if (!row?.payload) {");
const branch = src.slice(branchStart, src.indexOf("return routeStripeWebhookEvent", branchStart));
check("missing row branch exists", branchStart > 0);
check("missing row branch throws", /throw new Error\(/.test(branch));
check("missing row branch does not return false", !/return false/.test(branch));
check("mark-processed step is after the route step", src.indexOf('step.run("mark-processed"') > branchStart);
check("onFailure still writes the durable alert", src.includes("recordWebhookAlert") && src.includes("PROCESSING_FAILED"));

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("F-3913 checks passed");

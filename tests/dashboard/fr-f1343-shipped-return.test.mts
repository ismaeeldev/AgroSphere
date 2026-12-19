// F-1343 regression: a shipped parcel that comes back can be sent back to processing; nothing else about the state machine loosened.
// Run: npx tsx tests/dashboard/fr-f1343-shipped-return.test.mts
import { readFileSync } from "node:fs";
import { getValidNextStatuses, isAllowedTransition } from "../../lib/orders/transitions";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("staff can send a shipped order back to processing", isAllowedTransition("shipped", "processing", "staff"));
check("staff can still mark a shipped order delivered", isAllowedTransition("shipped", "delivered", "staff"));
check("shipped order cannot be cancelled directly (refund path stays separate)", !isAllowedTransition("shipped", "cancelled", "staff"));
check("delivered stays terminal for staff", getValidNextStatuses("delivered", "staff").length === 0);
check("the system (webhook) column is unchanged: shipped may only go disputed or refunded", ["disputed", "refunded"].every((s) => isAllowedTransition("shipped", s as never, "system")) && !isAllowedTransition("shipped", "processing", "system"));
check("a customer or other actor cannot use the new edge", !isAllowedTransition("shipped", "processing", "oversold_resolution"));
check("valid next steps for a shipped order are delivered and processing", getValidNextStatuses("shipped", "staff").sort().join() === "delivered,processing");
check("processing can still be shipped again or cancelled (re-ship / cancel paths exist)", isAllowedTransition("processing", "shipped", "staff") && isAllowedTransition("processing", "cancelled", "staff"));

const ui = readFileSync("components/dashboard/orders/OrderStatusControl.tsx", "utf8");
check("the button explains itself: 'Parcel returned: back to processing'", /Parcel returned: back to processing/.test(ui));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

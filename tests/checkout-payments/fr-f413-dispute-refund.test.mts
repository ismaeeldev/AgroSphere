// F-413 regression: staff must not refund an order while a chargeback is open.
// Run: npx tsx tests/checkout-payments/fr-f413-dispute-refund.test.mts
import { STAFF_REFUNDABLE_STATUSES } from "../../lib/payments/issue-refund";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const list = STAFF_REFUNDABLE_STATUSES as readonly string[];
check("disputed order is NOT staff-refundable", !list.includes("disputed"));
check("paid, shipped and delivered orders stay refundable", ["payment_confirmed", "processing", "shipped", "delivered"].every((s) => list.includes(s)));
check("cancelled-paid orders stay refundable", list.includes("cancelled"));
check("pending (unpaid) orders are not refundable", !list.includes("pending"));

if (failures) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");

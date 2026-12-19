// F-451 guard: staff see how long an oversold order has before it is refunded automatically (F-201).
// Run: npx tsx tests/checkout-payments/fr-f451-oversold-deadline.test.mts
import { readFileSync } from "node:fs";
import { oversoldHoursLeft } from "../../lib/orders/oversold-window";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const now = new Date("2026-06-10T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
check("a brand-new order has 72 hours left", oversoldHoursLeft(ago(0), now) === 72);
check("24 hours old has 48 left", oversoldHoursLeft(ago(24), now) === 48);
check("partial hours round up (never promise less time than there is)", oversoldHoursLeft(new Date(ago(10).getTime() - 30 * 60_000), now) === 62);
check("exactly at the deadline is 0", oversoldHoursLeft(ago(72), now) === 0);
check("overdue never goes negative", oversoldHoursLeft(ago(500), now) === 0);

const ui = readFileSync("components/dashboard/orders/OrderDetailClient.tsx", "utf8");
check("the decision banner shows the automatic-refund countdown for Stripe-paid orders", /refunded in full automatically in about/.test(ui) && /order\.hasStripePayment && \(/.test(ui));
check("an overdue order says it will be refunded in the next run", /past its decision window/.test(ui));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

// F-201 guard (database-free): the 72 h overdue rule and the job's wiring.
// The real refund run is covered by tests/checkout-payments/fr-f201-oversold-auto-refund-db.test.mts.
// Run: npx tsx tests/checkout-payments/fr-f201-oversold-auto-refund.test.mts
import { readFileSync } from "node:fs";
import { isOversoldOverdue, OVERSOLD_AUTO_REFUND_AFTER_HOURS } from "../../lib/orders/oversold-window";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const now = new Date("2026-06-10T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
check("window is 72 hours", OVERSOLD_AUTO_REFUND_AFTER_HOURS === 72);
check("71h59m old is NOT overdue", !isOversoldOverdue(new Date(ago(72).getTime() + 60_000), now));
check("exactly 72h is overdue", isOversoldOverdue(ago(72), now));
check("a week old is overdue", isOversoldOverdue(ago(168), now));
check("a fresh order is not overdue", !isOversoldOverdue(ago(1), now));

const src = readFileSync("lib/orders/oversold-auto-refund.ts", "utf8");
check("only paid oversold orders", /status: "payment_confirmed_oversold"/.test(src));
check("only orders with a Stripe payment (off-platform orders are never touched)", /stripePaymentIntentId: \{ not: null \}/.test(src));
check("demo tenants are never refunded", /tenant: \{ isDemo: false \}/.test(src));
check("uses the normal Refund & Cancel path (single code path)", /refundAndCancelOversoldOrder/.test(src));
check("one bad order cannot stop the batch", /try \{[\s\S]*\} catch \(err\)/.test(src));
check("the batch is bounded", /take: BATCH/.test(src));

const fn = readFileSync("lib/inngest/functions/oversold-auto-refund.ts", "utf8");
check("job runs daily on a cron, one at a time", /cron: "TZ=UTC \d+ \d+ \* \* \*"/.test(fn) && /concurrency: \{ limit: 1 \}/.test(fn));
const route = readFileSync("app/api/inngest/route.ts", "utf8");
check("job is registered with Inngest", /^\s+oversoldAutoRefund,$/m.test(route) && /oversold-auto-refund"/.test(route));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

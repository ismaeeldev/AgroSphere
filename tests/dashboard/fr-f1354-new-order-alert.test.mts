// F-1354 guard: staff get an alert when an order is paid (once per order, never for oversold orders which have their own alert).
// Run: npx tsx tests/dashboard/fr-f1354-new-order-alert.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const enq = readFileSync("lib/orders/notifications.ts", "utf8");
check("alert kind new_order exists", /"customer_cancelled" \| "refund_failed" \| "new_order"/.test(enq));
check("new_order uses a deterministic once-per-order event id", /onceOnly = params\.kind === "customer_cancelled" \|\| params\.kind === "new_order"/.test(enq) && /\.\.\.\(onceOnly \? \{ id:/.test(enq));
check("a failed enqueue is parked in the durable outbox", /kind: "staff_alert"/.test(enq));

const fn = readFileSync("lib/inngest/functions/order-notifications.ts", "utf8");
check("the alert job accepts new_order", /"refund_failed" \| "new_order"/.test(fn));
check("recipients are owner, admin and order managers only", /hasSome: \["tenant_owner", "tenant_admin", "order_manager"\]/.test(fn));

const mail = readFileSync("lib/notifications/orders.ts", "utf8");
check("email has a New paid order subject", /New paid order \$\{orderNumber\}/.test(mail));
check("email body never includes customer personal data", !/shippingAddress|customerEmail|customerName/.test(mail.slice(mail.indexOf("sendStaffOrderAlertEmailInner"))));

const pay = readFileSync("lib/stripe/handlers/payment-confirmation.ts", "utf8");
check("payment confirmation enqueues new_order for non-oversold orders", /if \(!oversold\) await enqueueStaffOrderAlert\(\{ orderId, tenantId, kind: "new_order" \}\)/.test(pay));
check("the staff alert is not blocking: failures are swallowed", /\.catch\(\(\) => false\)/.test(pay));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

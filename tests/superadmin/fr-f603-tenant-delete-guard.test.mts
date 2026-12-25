// F-603 regression: tenant deletion needs a reason and must not strand paid, undelivered orders or open disputes without an explicit,
// audited acknowledgement.
// Run: npx tsx tests/superadmin/fr-f603-tenant-delete-guard.test.mts
import { readFileSync } from "node:fs";
import { OPEN_PAID_ORDER_STATUSES, deleteBlockedByOpenOrders, openOrdersMessage } from "../../lib/tenant-delete-guard";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("no open paid orders -> not blocked", !deleteBlockedByOpenOrders(0, undefined));
check("open paid orders, no acknowledgement -> BLOCKED", deleteBlockedByOpenOrders(3, undefined));
check("open paid orders, acknowledged false -> BLOCKED", deleteBlockedByOpenOrders(1, false));
check("open paid orders, acknowledged true -> allowed", !deleteBlockedByOpenOrders(3, true));
check("statuses cover paid-but-unfinished and disputed orders", ["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "disputed"].every((s) => (OPEN_PAID_ORDER_STATUSES as readonly string[]).includes(s)));
check("finished/unpaid states are not blockers", !["pending", "payment_failed", "delivered", "cancelled", "refunded"].some((s) => (OPEN_PAID_ORDER_STATUSES as readonly string[]).includes(s)));
check("message singular/plural", /1 paid order that is/.test(openOrdersMessage(1)) && /2 paid orders that are/.test(openOrdersMessage(2)));

const route = readFileSync("app/api/super-admin/tenants/[id]/delete/route.ts", "utf8");
check("route requires a reason of at least 5 characters", /reason: z\.string\(\)\.trim\(\)\.min\(DELETE_REASON_MIN\)/.test(route));
check("route answers 409 open_paid_orders before deleting", route.indexOf("open_paid_orders") > 0 && route.indexOf("open_paid_orders") < route.indexOf("tenant.updateMany"));
check("reason and acknowledgement are written to the audit row", /reason: parsed\.data\.reason/.test(route) && /acknowledgedOpenOrders/.test(route));

const dialog = readFileSync("components/platform/tenants/DeleteTenantDialog.tsx", "utf8");
check("dialog sends the reason", /reason: reason\.trim\(\)/.test(dialog));
check("dialog offers the acknowledgement when the server asks for it", /open_paid_orders/.test(dialog) && /acknowledgeOpenOrders: acknowledged/.test(dialog));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

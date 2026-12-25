// F-414: pure planner for manual restock (database-free; part of `npm test`).
// Run: npx tsx tests/checkout-payments/fr-f414-restock-plan.test.mts
import { readFileSync } from "node:fs";
import { planRestock, RESTOCKABLE_ORDER_STATUSES } from "../../lib/orders/restock-plan";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const items = [
  { id: "a", quantity: 3, restockedQuantity: 0 },
  { id: "b", quantity: 2, restockedQuantity: 2 },
];
check("valid request is accepted", planRestock(items, [{ orderItemId: "a", quantity: 3 }]).ok === true);
check("partial quantity is accepted", planRestock(items, [{ orderItemId: "a", quantity: 1 }]).ok === true);
check("over the ordered quantity is refused", planRestock(items, [{ orderItemId: "a", quantity: 4 }]).ok === false);
check("a fully restocked line has nothing left", planRestock(items, [{ orderItemId: "b", quantity: 1 }]).ok === false);
check("zero is refused", planRestock(items, [{ orderItemId: "a", quantity: 0 }]).ok === false);
check("negative is refused", planRestock(items, [{ orderItemId: "a", quantity: -2 }]).ok === false);
check("fractional is refused", planRestock(items, [{ orderItemId: "a", quantity: 1.5 }]).ok === false);
check("NaN is refused", planRestock(items, [{ orderItemId: "a", quantity: Number.NaN }]).ok === false);
check("duplicate line is refused", planRestock(items, [{ orderItemId: "a", quantity: 1 }, { orderItemId: "a", quantity: 1 }]).ok === false);
check("unknown line is refused", planRestock(items, [{ orderItemId: "zzz", quantity: 1 }]).ok === false);
check("empty request is refused", planRestock(items, []).ok === false);
check("only shipped/delivered/refunded/cancelled orders can be restocked", ["shipped", "delivered", "refunded", "cancelled"].every((s) => (RESTOCKABLE_ORDER_STATUSES as readonly string[]).includes(s)) && !(RESTOCKABLE_ORDER_STATUSES as readonly string[]).includes("pending"));

const route = readFileSync("app/api/dashboard/orders/[id]/restock/route.ts", "utf8");
check("route is CSRF-wrapped and role-guarded", /withCsrfCheck\(tenantSubdomainFromRequest/.test(route) && /guardOrdersRoute/.test(route));
const fn = readFileSync("lib/orders/restock-returned.ts", "utf8");
check("claim is a conditional update (no double counting)", /restockedQuantity: \{ lte: item\.quantity - line\.quantity \}/.test(fn));
check("already-restored and never-decremented orders are refused", /stockRestoredAt/.test(fn) && /stockDecrementedAt/.test(fn));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

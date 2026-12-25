// F-2100 regression: an order amount above Decimal(10,2) is refused with a clean error, not stored.
// Run: npx tsx tests/storefront/fr-f2100-order-limit.test.mts
import { readFileSync } from "node:fs";
import { isOrderAmountTooLarge, MAX_ORDER_AMOUNT_MAJOR } from "../../lib/checkout/order-limits";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("limit equals the Decimal(10,2) maximum", MAX_ORDER_AMOUNT_MAJOR === 99_999_999.99);
check("the limit itself is allowed", !isOrderAmountTooLarge(99_999_999.99));
check("a cent over is refused", isOrderAmountTooLarge(100_000_000));
check("20 bags at 5,000,000 VND (100,000,000) is refused", isOrderAmountTooLarge(20 * 5_000_000));
check("a normal order is allowed", !isOrderAmountTooLarge(1234.5));
check("NaN is refused", isOrderAmountTooLarge(Number.NaN));
check("Infinity is refused", isOrderAmountTooLarge(Number.POSITIVE_INFINITY));

const session = readFileSync("lib/checkout/stripe-session.ts", "utf8");
const route = readFileSync("app/api/storefront/checkout/create-session/route.ts", "utf8");
check("checkout throws before order.create", session.indexOf("isOrderAmountTooLarge(fromMinorUnits(subtotalMinor") > 0 && session.indexOf("isOrderAmountTooLarge(") < session.indexOf("tx.order.create"));
check("route maps it to a 400 order_total_too_large", /order_total_too_large/.test(route));

const schema = readFileSync("prisma/schema.prisma", "utf8");
check("Order.total is still Decimal(10,2) (limit matches the column)", /total\s+Decimal\s+@db\.Decimal\(10, 2\)/.test(schema.slice(schema.indexOf("model Order {"))));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

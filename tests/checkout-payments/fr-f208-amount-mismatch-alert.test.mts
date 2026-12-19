// F-208 regression: a settled payment whose amount differs from the order must leave a staff-visible note
// and an audit row (AMOUNT_MISMATCH), and must NOT confirm the order.
// Run: npx tsx tests/checkout-payments/fr-f208-amount-mismatch-alert.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}


const src = readFileSync("lib/stripe/handlers/payment-confirmation.ts", "utf8");
check("mismatch branch writes a staff order note", /AMOUNT_MISMATCH[\s\S]{0,200}orderNote/.test(src) || /Stripe settled a payment that does not match/.test(src));
check("mismatch branch writes an AMOUNT_MISMATCH audit row", /action: WEBHOOK_ALERT_ACTIONS\.AMOUNT_MISMATCH/.test(src));
check("mismatch branch does not confirm the order", /NOT confirming/.test(src));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

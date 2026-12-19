// F-2400 regression: Back from Stripe + Pay again must reuse the SAME attempt key (no second order);
// the key is cleared only on the success page.
// Run: npx tsx tests/checkout-payments/fr-f2400-attempt-key.test.mts
import { readFileSync } from "node:fs";
import { attemptKeyFor, checkoutFingerprint, clearAttemptKey } from "../../lib/checkout/attempt-key";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const fp = checkoutFingerprint([{ productId: "p1", quantity: 2 }], null);
const k1 = attemptKeyFor(fp);
const k2 = attemptKeyFor(fp);
check("same cart gives the same key (Back + Pay again reuses it)", k1 === k2);
check("changed cart gives a new key", attemptKeyFor(checkoutFingerprint([{ productId: "p1", quantity: 3 }], null)) !== k1);
clearAttemptKey();
check("after clearAttemptKey a new attempt gets a new key", attemptKeyFor(fp) !== k1);

const view = readFileSync("components/storefront/checkout/CheckoutView.tsx", "utf8");
const success = readFileSync("components/storefront/checkout/CheckoutSuccessStatus.tsx", "utf8");
check("checkout page no longer clears the key before the Stripe redirect", !/clearAttemptKey\(\)/.test(view));
check("success page clears the key", /clearAttemptKey\(\)/.test(success));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

// F-003 + SD-121 regression: the lock copy states 12 months, and grandfathering never charges more than the list price.
// Run: npx tsx tests/storefront/fr-f003-price-lock.test.mts
import { readFileSync } from "node:fs";
import { effectivePrice } from "../../lib/billing/pricing";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const now = new Date("2026-06-01T00:00:00Z");
const locked = new Date("2026-03-01T00:00:00Z"); // inside the 12-month window
const expired = new Date("2024-01-01T00:00:00Z"); // outside it
const base = { priceLockedAt: locked, lockedPriceMinor: 5000, customPriceOverrideMajor: null } as never;

check("locked price applies when list went UP", effectivePrice(base, 7000, now).amountMinor === 5000);
check("locked price is capped by the list price when list went DOWN", effectivePrice(base, 3000, now).amountMinor === 3000);
check("equal list and lock stays the same", effectivePrice(base, 5000, now).amountMinor === 5000);
check("source is grandfathered inside the window", effectivePrice(base, 7000, now).source === "grandfathered");
check("expired lock uses the list price", effectivePrice({ priceLockedAt: expired, lockedPriceMinor: 5000, customPriceOverrideMajor: null } as never, 7000, now).amountMinor === 7000);
check("custom override still wins", effectivePrice({ priceLockedAt: locked, lockedPriceMinor: 5000, customPriceOverrideMajor: 12.5 } as never, 7000, now).amountMinor === 1250);

const wizard = readFileSync("components/marketing/SignupWizard.tsx", "utf8");
check("wizard no longer promises an unlimited lock", !/as long as you stay on this plan/.test(wizard));
check("wizard states the 12-month lock", /first 12 months/.test(wizard));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

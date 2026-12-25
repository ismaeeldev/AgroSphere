// F-601 guard: MRR and the daily MRR snapshot count only tenants that have a Stripe subscription, and a locked price never
// exceeds the current list price. (Numeric reconciliation is covered by tests/superadmin/superadmin-c-analytics-db.test.mts.)
// Run: npx tsx tests/superadmin/fr-f601-mrr-paying-only.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

for (const f of ["lib/billing/platform-mrr.ts", "lib/billing/mrr-snapshot.ts"]) {
  const src = readFileSync(f, "utf8");
  check(`${f}: only subscribed tenants`, /"stripeSubscriptionId" IS NOT NULL/.test(src));
  check(`${f}: locked price capped at list`, /LEAST\(t\."lockedPriceMinor", round\(p\."listPrice" \* 100\)\)/.test(src));
  check(`${f}: still excludes demo and deleted tenants`, /"isDemo" = false/.test(src) && /"deletedAt" IS NULL/.test(src));
}

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

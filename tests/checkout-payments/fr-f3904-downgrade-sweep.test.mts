// F-3904 / F-424 guard: the safety-net job that applies scheduled downgrades at period end exists, runs daily and is registered with Inngest.
// (The sweep's behaviour against the real database is covered by tests/audit/audit-a2-sd102-plan-change-db.test.mts.)
// Run: npx tsx tests/checkout-payments/fr-f3904-downgrade-sweep.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const fn = readFileSync("lib/inngest/functions/platform-billing.ts", "utf8");
check("function billingApplyPendingPlanChanges exists", /export const billingApplyPendingPlanChanges = inngest\.createFunction/.test(fn));
check("it runs daily on a cron", /billing-apply-pending-plan-changes[\s\S]{0,200}cron: "TZ=UTC \d+ \d+ \* \* \*"/.test(fn));
check("it runs one at a time", /billing-apply-pending-plan-changes[\s\S]{0,260}concurrency: \{ limit: 1 \}/.test(fn));
check("it calls the sweep", /applyDuePendingPlanChanges\(\)/.test(fn));

const route = readFileSync("app/api/inngest/route.ts", "utf8");
check("it is imported by the Inngest route", /billingApplyPendingPlanChanges[^;\n]*\} from "@\/lib\/inngest\/functions\/platform-billing"/.test(route) || /import \{[^}]*billingApplyPendingPlanChanges[^}]*\}/.test(route));
check("it is in the served function list", /^\s+billingApplyPendingPlanChanges,$/m.test(route));

const sweep = readFileSync("lib/billing/self-service.ts", "utf8");
check("the sweep only touches downgrades whose period has ended", /pendingPlan: \{ not: null \}, currentPeriodEnd: \{ lte: now \}/.test(sweep));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

// F-002 + F-015 regression: the public FAQ states the trial length from the real constant and the cancel consequence.
// Run: npx tsx tests/marketing/fr-f002-trial-faq.test.mts
import { FAQ_GROUPS } from "../../lib/marketing-faq";
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const TRIAL_DAYS = Number(/export const TRIAL_DAYS = (\d+)/.exec(readFileSync("lib/billing/trial.ts", "utf8"))?.[1]);
const all = FAQ_GROUPS.flatMap((g) => g.items);
const trial = all.find((i) => /free trial/i.test(i.q));
const cancel = all.find((i) => /if I cancel/i.test(i.q));
check("FAQ has a trial entry", !!trial);
check(`trial answer matches TRIAL_DAYS (${TRIAL_DAYS})`, !!trial && trial.a.includes(`${TRIAL_DAYS}-day`));
check("trial answer says how billing starts", !!trial && /billing page/i.test(trial.a) && /suspended/i.test(trial.a));
check("FAQ has a cancel entry", !!cancel);
check("cancel answer warns customers lose order access", !!cancel && /cannot view their orders/i.test(cancel.a));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

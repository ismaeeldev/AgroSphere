// F-455 regression: a dosage multiplier typo (10 instead of 1) is refused SERVER-SIDE; every multiplier path uses the same parser.
// Run: npx tsx tests/checkout-payments/fr-f455-multiplier-cap.test.mts
import { readFileSync } from "node:fs";
import { MULTIPLIER_MAX, MULTIPLIER_MIN, parseMultiplier } from "../../lib/dosage/shared";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("cap is 5.0 and floor is 0.1", MULTIPLIER_MAX === 5 && MULTIPLIER_MIN === 0.1);
check("1 is accepted", parseMultiplier(1).ok);
check("the typo 10 is refused", !parseMultiplier(10).ok);
check("5.0 (the maximum) is accepted", parseMultiplier(5).ok);
check("5.01 is refused", !parseMultiplier(5.01).ok);
check("0.1 (the minimum) is accepted", parseMultiplier(0.1).ok);
check("0.09 is refused", !parseMultiplier(0.09).ok);
check("0 and negatives are refused", !parseMultiplier(0).ok && !parseMultiplier(-1).ok);
check("NaN, Infinity, empty and non-numbers are refused", [Number.NaN, Number.POSITIVE_INFINITY, "", "  ", "abc", null, undefined, {}].every((v) => !parseMultiplier(v).ok));
check("three decimals are refused", !parseMultiplier(1.234).ok);
check("a numeric string is parsed", (() => { const r = parseMultiplier("1.25"); return r.ok && r.value === 1.25; })());

const shared = readFileSync("lib/dosage/shared.ts", "utf8");
check("crop multiplier uses the parser", /parseMultiplier\(b\.multiplier\)/.test(shared));
check("severity multipliers use the parser", /parseMultiplier\(b\[level\]\)/.test(shared));
check("per-product stage/target multipliers use the parser", /parseMultiplier\(r\.multiplier\)/.test(shared));
const ui = readFileSync("components/dashboard/dosage/MultiplierInput.tsx", "utf8");
check("the dashboard input shows the same bound", /parseMultiplier/.test(ui));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

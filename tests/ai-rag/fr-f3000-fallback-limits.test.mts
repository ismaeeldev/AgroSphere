// F-3000 guard: the Anthropic fallback must be subject to the company's daily and monthly SPEND caps.
// Static guard on the gate source (the gate needs a live Redis/DB harness; the full path is covered by tests/byok/db.test.mts).
// Run: npx tsx tests/ai-rag/fr-f3000-fallback-limits.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const gate = readFileSync("lib/ai/byok/gate.ts", "utf8");
check("no fallbackOnly bypass of spend caps remains", !/fallbackOnly/.test(gate.replace(/\/\/.*$/gm, "")));
check("daily spend cap is always reserved when set", /if \(s\.dailySpendMicro !== null\) wants\.push/.test(gate));
check("monthly spend cap is always reserved when set", /if \(s\.monthlySpendMicro !== null\) wants\.push/.test(gate));
check("an invalid own key still needs the explicit fallback opt-in", /if \(!s\?\.fallbackEnabled\) return \{ allowed: false/.test(gate));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

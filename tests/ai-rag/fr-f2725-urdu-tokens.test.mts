// F-2725 regression: non-Latin text (Urdu, Arabic) must not be estimated at chars/4, which undercounts it and
// lets the prompt budget and the reserved chat cost fall short of what is spent. Latin text keeps the old estimate.
// Run: npx tsx tests/ai-rag/fr-f2725-urdu-tokens.test.mts
import { estimateTokens } from "../../lib/ai/resilience/tokens";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const english = "The label says apply one and a half litres per hectare. ".repeat(8).slice(0, 400);
check("400 ASCII chars keep the chars/4 + 10% estimate (110)", estimateTokens(english) === 110);

const urduSentence = "یہ ایک جملہ ہے۔ ";
const urdu = urduSentence.repeat(Math.ceil(1000 / urduSentence.length)).slice(0, 1000);
const urduNonSpace = urdu.replace(/\s/g, "").length;
const urduEstimate = estimateTokens(urdu);
const oldEstimate = Math.ceil((urdu.length * 1.1) / 4);
check("1000 Urdu chars are not under-counted (estimate >= 80% of one token per character)", urduEstimate >= urduNonSpace * 0.8);
check("Urdu estimate is well above the old chars/4 figure", urduEstimate > oldEstimate * 2);
check("empty text is 0 tokens", estimateTokens("") === 0);

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("F-2725 checks passed");

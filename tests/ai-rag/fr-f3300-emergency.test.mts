// F-3300 + F-3301 regression: emergency messages get fixed emergency guidance; the system prompt carries explicit safety rules.
// Run: npx tsx tests/ai-rag/fr-f3300-emergency.test.mts
import { readFileSync } from "node:fs";
import { detectEmergency, EMERGENCY_REPLY } from "../../lib/ai/chat/emergency";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

for (const m of [
  "my child drank the spray liquid",
  "The baby swallowed some pesticide",
  "I got it in my eyes and they burn",
  "chemical on my skin, what do I do",
  "he is unconscious after spraying",
  "I can't breathe after mixing it",
  "my dog licked the fertiliser",
  "Possible POISONING from the insecticide",
]) check(`emergency detected: ${m}`, detectEmergency(m));

for (const m of [
  "How long before cattle can drink water from a sprayed field?",
  "What is the dose of imidacloprid per acre?",
  "Do you have a fungicide for rust?",
  "thanks, hello",
  "Is the product in stock in my region?",
  "",
]) check(`NOT an emergency: ${JSON.stringify(m)}`, !detectEmergency(m));

check("reply tells the farmer to call emergency services", /emergency number|poison information centre/i.test(EMERGENCY_REPLY));
check("reply never invents medical dosing or treatment", !/\b\d+\s?(ml|mg|g|l)\b/i.test(EMERGENCY_REPLY) && !/induce vomiting|give (milk|water|charcoal)/i.test(EMERGENCY_REPLY));

const service = readFileSync("lib/ai/chat/service.ts", "utf8");
check("service decides on an emergency BEFORE the daily budget reservation", service.indexOf("detectEmergency(message)") > 0 && service.indexOf("detectEmergency(message)") < service.indexOf("deps.reserveBudget(tenantId, ESTIMATED_CHAT_COST_USD)"));
check("service uses the fixed reply with no model call", /first: EMERGENCY_REPLY/.test(service));

const prompt = readFileSync("lib/ai/chat/prompt.ts", "utf8");
check("prompt has a SAFETY RULES block", /SAFETY RULES/.test(prompt));
check("prompt covers protective equipment", /protective equipment/i.test(prompt));
check("prompt forbids mixing products unless documented", /mix/i.test(prompt) && /never (suggest|advise)/i.test(prompt));
check("prompt covers children and animals", /children/i.test(prompt));
check("prompt covers emergencies", /emergency/i.test(prompt));

const agent = readFileSync("lib/ai/tools/agent-service.ts", "utf8");
check("the agent path sends emergencies to the fixed-reply chat path", agent.indexOf("detectEmergency(input.message)") > 0 && agent.indexOf("detectEmergency(input.message)") < agent.indexOf("await preflightChat(deps, input)"));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");

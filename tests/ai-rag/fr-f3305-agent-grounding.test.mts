// F-3305: numbers in an agent answer must come from a tool result, the farmer's message or earlier turns.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ungroundedAgainstTexts } from "../../lib/rag/grounding";
test("grounded numbers pass, invented ones are reported", () => {
  const tool = ['<tool_result tool="dose_calculator">{"headline":"Use 1.25 L for 0.5 acre","perTank":"375 mL"}</tool_result>'];
  assert.deepEqual(ungroundedAgainstTexts("Use 1.25 L in total, 375 mL per tank.", tool, "dose for 0.5 acre?"), []);
  assert.deepEqual(ungroundedAgainstTexts("Use 9 L in total.", tool, "dose for 0.5 acre?"), ["9"]);
  assert.deepEqual(ungroundedAgainstTexts("You said 20 L tank, fine.", [], "my 20 L tank"), []);
});
test("agent service applies it and keeps the tool outputs", () => {
  const a = readFileSync(new URL("../../lib/ai/tools/agent-service.ts", import.meta.url), "utf8");
  assert.ok(a.includes("ungroundedAgainstTexts([") || a.includes("ungroundedAgainstTexts(answer, [...loop.toolOutputs"));
  assert.ok(a.includes("isDoseQuestion(message) ? NO_CONTEXT_REPLY : answer + UNVERIFIED_NOTE"));
  assert.ok(readFileSync(new URL("../../lib/ai/tools/loop.ts", import.meta.url), "utf8").includes("result.toolOutputs.push(run.modelText)"));
});

// F-735: AI synthetic probes (chat, diagnose) run once an hour; checkout runs every 5 minutes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { syntheticChecksDue } from "../../lib/observability/synthetic";
test("schedule", () => {
  const at = (min: number) => new Date(Date.UTC(2026, 5, 1, 10, min));
  assert.deepEqual([...syntheticChecksDue(at(0))], ["checkout", "chat", "diagnose"]);
  for (const m of [5, 10, 25, 55]) assert.deepEqual([...syntheticChecksDue(at(m))], ["checkout"], `minute ${m}`);
  let aiRuns = 0; for (let m = 0; m < 60; m += 5) if (syntheticChecksDue(at(m)).includes("chat")) aiRuns++;
  assert.equal(aiRuns, 1, "one AI probe per hour = 24 a day instead of 288");
});

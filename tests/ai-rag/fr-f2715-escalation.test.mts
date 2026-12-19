// F-2715: an answer that sends the farmer to a field officer or to the company gets a route to Nearby help.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ESCALATION_RE } from "../../lib/ai/chat/display-text";

test("answers that point to a field officer or the company match", () => {
  assert.ok(ESCALATION_RE.test("Please contact a field officer for advice on this."));
  assert.ok(ESCALATION_RE.test("Please contact the company before applying."));
});

test("ordinary product answers do not show the escalation link", () => {
  assert.ok(!ESCALATION_RE.test("Apply 2 ml per litre of water every 14 days."));
  assert.ok(!ESCALATION_RE.test("Our field trial showed good results."));
});

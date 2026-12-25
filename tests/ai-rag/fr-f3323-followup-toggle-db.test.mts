// F-3323: diagnosis follow-up has its own switch. The settings parser accepts it, and it is independent of the smart assistant flag.
// The persona module imports the moderation client, so this file is named *-db (suite convention); no database is used here.
// Run: npx tsx --env-file=.env.local --test tests/ai-rag/fr-f3323-followup-toggle-db.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";

const { parsePersonaInput } = await import("../../lib/ai/chat/persona");

const base = { chatbotEnabled: true, chatAssistantName: "", chatTone: "friendly", chatSystemPromptPrefix: "" };

test("F-3323: the settings parser accepts the follow-up switch and rejects non-boolean values", () => {
  const on = parsePersonaInput({ ...base, diagnosisFollowupEnabled: true });
  assert.ok(on.ok && on.data.diagnosisFollowupEnabled === true);
  const off = parsePersonaInput({ ...base, diagnosisFollowupEnabled: false, chatAgentEnabled: true });
  assert.ok(off.ok && off.data.diagnosisFollowupEnabled === false && off.data.chatAgentEnabled === true, "the two switches are parsed separately");
  const omitted = parsePersonaInput(base);
  assert.ok(omitted.ok && !("diagnosisFollowupEnabled" in omitted.data), "omitted -> stored value untouched");
  const bad = parsePersonaInput({ ...base, diagnosisFollowupEnabled: "yes" });
  assert.ok(!bad.ok && bad.field === "diagnosisFollowupEnabled");
});

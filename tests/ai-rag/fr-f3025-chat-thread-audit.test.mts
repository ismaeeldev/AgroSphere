// F-3025: opening a customer chat conversation is an audited action with a label and a visibility, so the audit page shows it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AUDIT_ACTIONS } from "../../lib/audit-actions";
import { AUDIT_ACTION_LABELS, AUDIT_ACTION_VISIBILITY } from "../../lib/audit/action-labels";

test("the chat-thread view action exists, is labelled and is visible", () => {
  assert.equal(AUDIT_ACTIONS.AI_CHAT_THREAD_VIEWED, "ai_chat_thread_viewed");
  assert.equal(AUDIT_ACTION_LABELS.ai_chat_thread_viewed, "Viewed a customer chat conversation");
  assert.equal(AUDIT_ACTION_VISIBILITY.ai_chat_thread_viewed, "visible");
});

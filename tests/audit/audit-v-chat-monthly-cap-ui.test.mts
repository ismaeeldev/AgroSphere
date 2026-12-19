// V-001 (live verification): the server answered 429 monthly_cap with a plain explanation, but the chat widget mapped every unknown error to the generic
// "Something went wrong - please try again" + Retry (a retry can never succeed until the allowance resets). The widget now shows the server message as an inline notice.
// Run: npx tsx tests/audit/audit-v-chat-monthly-cap-ui.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyFailure } from "../../components/storefront/chatbot/stream-client.ts";

describe("V-001 chat widget monthly_cap", () => {
  it("classifies 429 monthly_cap separately from llm_error and the other limits", () => {
    assert.equal(classifyFailure(429, { error: "monthly_cap" }), "monthly_cap");
    assert.equal(classifyFailure(429, { error: "daily_cap" }), "daily_cap");
    assert.equal(classifyFailure(429, { error: "session_throttled" }), "throttled");
    assert.equal(classifyFailure(502, { error: "llm_error" }), "llm_error");
    assert.equal(classifyFailure(500, null), "llm_error");
  });
  it("ChatPanel renders a notice (not the generic error with Retry) for monthly_cap", () => {
    const src = readFileSync(new URL("../../components/storefront/chatbot/ChatPanel.tsx", import.meta.url), "utf8");
    const i = src.indexOf('kind === "monthly_cap"');
    assert.ok(i > 0, "monthly_cap branch exists");
    const branch = src.slice(i, src.indexOf('kind === "disclaimer"', i));
    assert.match(branch, /kind: "notice"/);
    assert.doesNotMatch(branch, /LLM_ERROR_MESSAGE|retryText/);
  });
});

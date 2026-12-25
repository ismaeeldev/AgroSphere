// F-3308: when the Anthropic fallback serves a turn, the daily cap is topped up by the difference from the OpenAI reservation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackTopUpUsd, ESTIMATED_CHAT_COST_USD, ANTHROPIC_FALLBACK_TOPUP_USD } from "../../lib/ai/chat/constants";

test("no top-up when OpenAI serves the turn", () => {
  assert.equal(fallbackTopUpUsd("openai"), 0);
});

test("the Anthropic fallback brings the counted cost to its worst-case price", () => {
  assert.equal(Number((ESTIMATED_CHAT_COST_USD + fallbackTopUpUsd("anthropic")).toFixed(4)), 0.009);
  assert.equal(ANTHROPIC_FALLBACK_TOPUP_USD > 0, true);
});

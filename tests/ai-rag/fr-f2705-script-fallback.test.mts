// F-2705: greetings and the not-found sentence follow the script the farmer typed (Urdu, Hindi, Punjabi).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSmallTalk, shouldShortCircuitNoContext } from "../../lib/ai/chat/small-talk";
import { noContextReplyFor, NO_CONTEXT_REPLY, isNoGroundedAnswer } from "../../lib/ai/chat/service";

test("Urdu greeting is small talk, so it is answered by the model, not the not-found sentence", () => {
  assert.equal(isSmallTalk("السلام علیکم"), true);
  assert.equal(isSmallTalk("شکریہ"), true);
  assert.equal(shouldShortCircuitNoContext("السلام علیکم", 0), false);
});

test("Hindi and Punjabi greetings are small talk", () => {
  assert.equal(isSmallTalk("नमस्ते"), true);
  assert.equal(isSmallTalk("ਸਤ ਸ੍ਰੀ ਅਕਾਲ"), true);
});

test("a real Urdu question with no matching chunks gets the fallback in Urdu", () => {
  const msg = "میری کپاس پر سفید مکھی ہے";
  assert.equal(shouldShortCircuitNoContext(msg, 0), true);
  const reply = noContextReplyFor(msg);
  assert.ok(/[؀-ۿ]/.test(reply));
  assert.ok(!reply.includes("I don't have"));
  assert.equal(isNoGroundedAnswer(reply), true);
});

test("English questions keep the English fallback", () => {
  assert.equal(noContextReplyFor("What dose for wheat?"), NO_CONTEXT_REPLY);
  assert.equal(isNoGroundedAnswer(NO_CONTEXT_REPLY), true);
});

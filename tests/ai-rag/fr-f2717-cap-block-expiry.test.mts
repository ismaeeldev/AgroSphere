// F-2717: the browser-side "daily limit" block expires in minutes, and an old day-key value from the previous version is ignored.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isCapBlockFresh, CAP_BLOCK_MS } from "../../components/storefront/chatbot/stream-client";
test("fresh, expired and legacy values", () => {
  const now = 1_700_000_000_000;
  assert.equal(isCapBlockFresh(String(now - 60_000), now), true);
  assert.equal(isCapBlockFresh(String(now - CAP_BLOCK_MS - 1), now), false);
  assert.equal(isCapBlockFresh("2026-11-27", now), false);
  assert.equal(isCapBlockFresh(null, now), false);
  assert.equal(isCapBlockFresh(String(now + 5000), now), false);
});

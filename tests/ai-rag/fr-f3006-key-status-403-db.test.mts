// F-3006: only a 401 (the key itself rejected) marks a tenant's AI key invalid. A 403 for one model leaves the key valid.
import { test } from "node:test";
import assert from "node:assert/strict";
const { keyStatusForFailure } = await import("../../lib/ai/byok/context");

test("a 401 marks the key invalid", () => {
  assert.equal(keyStatusForFailure({ status: 401, message: "Incorrect API key" }), "invalid");
});

test("a 403 for one model (permission) does not invalidate the key", () => {
  assert.equal(keyStatusForFailure({ status: 403, message: "The model gpt-4o does not exist or you do not have access" }), null);
  assert.equal(keyStatusForFailure({ cause: { status: 403 } }), null);
});

test("an unknown status does not change the key", () => {
  assert.equal(keyStatusForFailure(new Error("socket hang up")), null);
});

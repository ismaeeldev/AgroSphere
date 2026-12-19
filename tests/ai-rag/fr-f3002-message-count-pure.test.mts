// F-3002: three provider steps of one answered message count as ONE message in the usage view (the same unit the gate enforces).
import { test } from "node:test";
import assert from "node:assert/strict";
import { countAnsweredMessages } from "../../lib/ai/byok/ledger";

test("rows of one message count once", () => {
  assert.equal(countAnsweredMessages([{ messageId: "m1" }, { messageId: "m1" }, { messageId: "m1" }]), 1);
});
test("distinct messages count separately; a row with no id counts on its own", () => {
  assert.equal(countAnsweredMessages([{ messageId: "m1" }, { messageId: "m2" }, { messageId: null }, { messageId: "m2" }]), 3);
  assert.equal(countAnsweredMessages([]), 0);
});

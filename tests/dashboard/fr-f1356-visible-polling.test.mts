import { test } from "node:test";
import assert from "node:assert/strict";
import { startVisiblePolling } from "../../lib/visible-polling";

test("F-1356 polls while visible, skips while hidden, stops on cleanup", async () => {
  let visible = true;
  let n = 0;
  const stop = startVisiblePolling(() => { n++; }, 10, () => visible);
  await new Promise((r) => setTimeout(r, 55));
  assert.ok(n >= 3, `ticked ${n}`);
  visible = false;
  const frozen = n;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(n, frozen);
  visible = true;
  stop();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(n <= frozen + 0, "no more ticks after stop");
});

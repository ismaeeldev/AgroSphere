import { test } from "node:test";
import assert from "node:assert/strict";
import { storeStatusNoticeForOrder } from "../../lib/profile/store-status-notice";

test("F-1110 paid orders get a notice only when the store is closed or paused", () => {
  assert.equal(storeStatusNoticeForOrder({ ready: true }, "processing"), null);
  assert.match(storeStatusNoticeForOrder({ ready: false, reason: "store_closed" }, "payment_confirmed")!, /closed/);
  assert.match(storeStatusNoticeForOrder({ ready: false, reason: "stripe_not_ready" }, "shipped")!, /paused/);
  assert.equal(storeStatusNoticeForOrder({ ready: false, reason: "store_closed" }, "delivered"), null);
  assert.equal(storeStatusNoticeForOrder({ ready: false, reason: "store_closed" }, "pending"), null);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { filterProfileOrders, type ProfileOrderRow } from "../../lib/profile/orders-shared";

const o = (id: string, status: ProfileOrderRow["status"]): ProfileOrderRow => ({ id, orderNumber: `#${id}`, createdAt: "2026-01-01", itemCount: 1, total: 1, refundedAmount: 0, currency: "USD", status });
const all = [o("AAAA1111", "delivered"), o("BBBB2222", "shipped"), o("CCCC3333", "cancelled"), o("DDDD4444", "delivered")];

test("F-1099 filter shows only delivered orders and searches by order number", () => {
  assert.deepEqual(filterProfileOrders(all, "delivered", "").map((x) => x.id), ["AAAA1111", "DDDD4444"]);
  assert.deepEqual(filterProfileOrders(all, "open", "").map((x) => x.id), ["BBBB2222"]);
  assert.deepEqual(filterProfileOrders(all, "closed", "").map((x) => x.id), ["CCCC3333"]);
  assert.deepEqual(filterProfileOrders(all, "all", "#cccc").map((x) => x.id), ["CCCC3333"]);
  assert.equal(filterProfileOrders(all, "all", "").length, 4);
});

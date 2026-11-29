// F-411: finance_manager sees the returns queue without Approve/Reject; F-439: staff list states the owner-only admin rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("returns queue hides actions without canAct; staff hint present", () => {
  const q = readFileSync("components/dashboard/orders/ReturnsQueueClient.tsx", "utf8");
  assert.match(q, /canAct \? RETURN_TRANSITIONS\[row\.status\] : \[\]/);
  assert.match(q, /canAct=\{canAct\}/);
  const p = readFileSync("app/(dashboard)/dashboard/orders/returns/page.tsx", "utf8");
  assert.match(p, /ORDER_ROLES/);
  assert.match(readFileSync("components/dashboard/staff/StaffManagementClient.tsx", "utf8"), /Only the store owner can remove an admin/);
});

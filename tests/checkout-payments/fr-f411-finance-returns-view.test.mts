// F-411: finance_manager can read the returns queue but not decide on it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ORDER_ROLES, ORDER_DETAIL_READ_ROLES } from "../../lib/orders/route-guard";
test("roles", () => {
  assert.ok(ORDER_DETAIL_READ_ROLES.includes("finance_manager") && !ORDER_ROLES.includes("finance_manager"));
  const list = readFileSync(new URL("../../app/api/dashboard/orders/returns/route.ts", import.meta.url), "utf8");
  const decide = readFileSync(new URL("../../app/api/dashboard/orders/returns/[id]/route.ts", import.meta.url), "utf8");
  assert.ok(list.includes("ORDER_DETAIL_READ_ROLES"));
  assert.ok(!decide.includes("ORDER_DETAIL_READ_ROLES"), "approve/reject stays order roles only");
});

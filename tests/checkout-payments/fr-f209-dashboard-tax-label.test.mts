// F-209: the dashboard order page shows "Calculated at payment" for tax on an unpaid order (the orders list shows totals only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("dashboard order detail labels unpaid tax", () => {
  const s = readFileSync("components/dashboard/orders/OrderDetailClient.tsx", "utf8");
  assert.match(s, /order\.status === "pending" \|\| order\.status === "payment_failed" \? "Calculated at payment"/);
  assert.ok(!/formatMoney\(row\.original\.tax/.test(readFileSync("components/dashboard/orders/OrdersListClient.tsx", "utf8")));
});

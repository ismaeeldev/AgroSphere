// F-244: the dashboard order page offers Edit address for editable statuses and PATCHes the address API.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADDRESS_EDIT_STATUSES } from "../../components/dashboard/orders/EditAddressDialog";
import { ADDRESS_EDITABLE_STATUSES } from "../../lib/orders/edit-address.ts";
test("UI statuses match the server rule and the button is wired", () => {
  assert.deepEqual([...ADDRESS_EDIT_STATUSES].sort(), [...ADDRESS_EDITABLE_STATUSES].sort());
  const detail = readFileSync("components/dashboard/orders/OrderDetailClient.tsx", "utf8");
  assert.match(detail, /Edit address/);
  assert.match(detail, /<EditAddressDialog/);
  const dlg = readFileSync("components/dashboard/orders/EditAddressDialog.tsx", "utf8");
  assert.match(dlg, /method: "PATCH"/);
  assert.match(dlg, /\/address/);
});

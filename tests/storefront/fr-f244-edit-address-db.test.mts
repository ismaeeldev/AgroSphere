// F-244: staff address correction before shipping.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withTenantContext } from "../../lib/auth-db";
import { editOrderAddress } from "../../lib/orders/edit-address";
import * as H from "../helpers/audit-a.mts";
const addr = { fullName: "Jo Farmer", phone: "+1 555 0100", line1: "5 New Rd", city: "Town", country: "US" };
test("edit address: audited, invoice stale, refused after shipping/invalid", async () => {
  const a = await H.seedTenant("standard");
  try {
    const o = await H.mkOrder(a, a.c1, [[0, 1]], { status: "processing" });
    const actor = { id: a.c1, nameSnapshot: "Staff" };
    assert.equal((await editOrderAddress(a.T, o.id, { ...addr, phone: "abc" }, actor)).ok, false);
    assert.deepEqual(await H.retrying(() => editOrderAddress(a.T, o.id, addr, actor)), { ok: true });
    const row = await withTenantContext(a.T, (tx) => tx.order.findFirst({ where: { id: o.id }, select: { shippingAddress: true, invoiceStaleAt: true } }));
    assert.equal((row!.shippingAddress as { line1: string }).line1, "5 New Rd");
    assert.ok(row!.invoiceStaleAt);
    const audits = await withTenantContext(a.T, (tx) => tx.auditLog.count({ where: { targetId: o.id, action: "order_address_corrected" } }));
    assert.equal(audits, 1);
    const shipped = await H.mkOrder(a, a.c1, [[0, 1]], { status: "shipped" });
    const r = await editOrderAddress(a.T, shipped.id, addr, actor);
    assert.equal(r.ok, false);
    assert.equal((await editOrderAddress(a.T, "nope", addr, actor)).ok, false);
  } finally { await H.purgeAll(a.T); }
});

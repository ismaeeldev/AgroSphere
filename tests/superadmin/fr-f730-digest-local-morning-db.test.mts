// F-730: the low-stock digest is sent in each store's local morning (hour 7), not at a fixed UTC hour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
import { localHour } from "../../lib/tz";
test("localHour", () => {
  const t = new Date("2026-06-15T14:30:00Z");
  assert.equal(localHour(t, "UTC"), 14);
  assert.equal(localHour(t, "America/Los_Angeles"), 7); // PDT, UTC-7
  assert.equal(localHour(t, "Asia/Kolkata"), 20); // UTC+5:30
});
test("a tenant is listed only in its own local 07:xx hour", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { listDigestTenantIds } = await import("../../lib/orders/low-stock-digest");
  const run = Date.now().toString(36);
  const id = await createTenant(`f730-${run}`, "standard", `F730 ${run}`);
  try {
    await prisma.tenant.update({ where: { id }, data: { timezone: "America/Los_Angeles", lowStockEmailDigestEnabled: true, status: "active" } });
    assert.ok((await listDigestTenantIds(new Date("2026-06-15T14:30:00Z"))).includes(id), "07:30 in Los Angeles");
    assert.ok(!(await listDigestTenantIds(new Date("2026-06-15T07:30:00Z"))).includes(id), "00:30 in Los Angeles");
    assert.ok((await listDigestTenantIds()).includes(id), "no clock given: all enabled tenants (unchanged behaviour)");
  } finally { await purgeTenant(id).catch(() => undefined); }
});

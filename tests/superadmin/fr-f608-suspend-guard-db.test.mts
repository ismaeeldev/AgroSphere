// F-608: the suspend helper only suspends an ACTIVE store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("suspend: active yes; pending, rejected, already suspended no", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { suspendTenant } = await import("../../lib/tenant-lifecycle");
  const sub = `f608-${Date.now().toString(36)}`;
  const T = await createTenant(sub, "standard", `F608 ${sub}`);
  try {
    const actor = { id: null, name: "system:test" };
    for (const st of ["pending", "rejected"] as const) {
      await prisma.tenant.update({ where: { id: T }, data: { status: st } });
      assert.equal(await suspendTenant(T, "billing", "x", actor), false, st);
      assert.equal((await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { status: true } })).status, st);
    }
    await prisma.tenant.update({ where: { id: T }, data: { status: "active" } });
    assert.equal(await suspendTenant(T, "billing", "x", actor), true);
    assert.equal(await suspendTenant(T, "billing", "x", actor), false);
  } finally { await purgeTenant(T); }
});

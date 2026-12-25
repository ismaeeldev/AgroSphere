// F-606: rejected applications lose personal data after 12 months; pending/recent ones are untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("rejected application anonymised after 12 months only", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { anonymizeOldRejectedApplications } = await import("../../lib/retention/contact-data");
  const run = Date.now().toString(36);
  const ids: string[] = [];
  try {
    for (const n of ["old", "recent", "pend"]) ids.push(await createTenant(`f606${n}-${run}`, "standard", `F606 ${n} ${run}`));
    for (const id of ids) await prisma.tenant.update({ where: { id }, data: { ownerName: "Jo", ownerEmail: `jo-${id}@f606.invalid`, businessRegistrationNumber: "REG-123456" } });
    await prisma.tenant.update({ where: { id: ids[0] }, data: { status: "rejected", rejectionReason: "no" } });
    await prisma.tenant.update({ where: { id: ids[1] }, data: { status: "rejected", rejectionReason: "no" } });
    const future = new Date(Date.now() + 13 * 30 * 86_400_000);
    // "now" 13 months ahead makes every row older than 12 months; verify scoping by running at real now first.
    assert.equal(await anonymizeOldRejectedApplications(new Date(), ids), 0, "fresh rejection is kept");
    assert.equal(await anonymizeOldRejectedApplications(future, [ids[0], ids[2]]), 1, "only the rejected one among the scoped ids");
    const rows = await prisma.tenant.findMany({ where: { id: { in: ids } }, select: { id: true, ownerEmail: true, ownerName: true, rejectionReason: true } });
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.equal(by[ids[0]].ownerEmail, null);
    assert.equal(by[ids[0]].ownerName, null);
    assert.equal(by[ids[0]].rejectionReason, null);
    assert.ok(by[ids[1]].ownerEmail, "not in scope, untouched");
    assert.ok(by[ids[2]].ownerEmail, "pending/active tenant untouched");
    assert.equal(await anonymizeOldRejectedApplications(future, [ids[0]]), 0, "idempotent");
  } finally { for (const id of ids) await purgeTenant(id).catch(() => undefined); }
});

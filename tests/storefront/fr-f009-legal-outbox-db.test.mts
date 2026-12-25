// F-009: legal material-change emails go through the outbox: one row per distinct owner, idempotent, retried until sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("legal change emails are queued once per owner and retried until sent", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const { enqueueLegalChangeEmails } = await import("../../lib/legal-documents");
  const { processOutboxForTenant } = await import("../../lib/notifications/outbox");
  const run = Date.now().toString(36);
  const ids: string[] = [];
  try {
    for (const n of ["a1", "a2", "b"]) ids.push(await createTenant(`f009${n}-${run}`, "standard", `F009 ${n} ${run}`));
    const emailA = `owner-a-${run}@f009.invalid`, emailB = `owner-b-${run}@f009.invalid`;
    await prisma.tenant.update({ where: { id: ids[0] }, data: { ownerEmail: emailA.toUpperCase() } });
    await new Promise((r) => setTimeout(r, 20));
    await prisma.tenant.update({ where: { id: ids[1] }, data: { ownerEmail: emailA } });
    await prisma.tenant.update({ where: { id: ids[2] }, data: { ownerEmail: emailB } });
    const first = await enqueueLegalChangeEmails("terms", 9001, ids);
    assert.deepEqual(first, { queued: 2, owners: 2 });
    assert.deepEqual(await enqueueLegalChangeEmails("terms", 9001, ids), { queued: 0, owners: 2 }, "second publish of the same version adds nothing");
    const rows = await Promise.all(ids.map((id) => withTenantContext(id, (tx) => tx.notificationOutbox.findMany({ where: { tenantId: id, kind: "legal_change_email" } }))));
    assert.equal(rows.flat().length, 2);
    const future = new Date(Date.now() + 86_400_000);
    const sent: string[] = [];
    let failFirst = true;
    const sender = async (_k: string, p: unknown) => { const to = (p as { to: string }).to; if (failFirst && to === emailB) { failFirst = false; throw new Error("boom"); } sent.push(to); };
    for (const id of ids) await processOutboxForTenant(id, future, undefined, sender);
    assert.deepEqual(sent.filter((s) => s === emailA).length, 1);
    assert.equal(sent.includes(emailB), false, "the failing recipient is not sent yet");
    const later = new Date(Date.now() + 2 * 86_400_000);
    for (const id of ids) await processOutboxForTenant(id, later, undefined, sender);
    assert.equal(sent.filter((s) => s === emailB).length, 1, "retry delivers it exactly once");
    assert.equal(sent.filter((s) => s === emailA).length, 1, "no duplicate");
  } finally { for (const id of ids) await purgeTenant(id).catch(() => undefined); }
});

// F-630: failed owner-invite emails are retried automatically on a backoff ladder and cleared once sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
import { inviteRetryDue, retryFailedInvites } from "../../lib/tenant-invite-retry";
import { prisma } from "../../lib/prisma";

test("ladder windows", () => {
  const now = new Date("2026-01-10T12:00:00Z");
  const ago = (m: number) => new Date(now.getTime() - m * 60_000);
  assert.equal(inviteRetryDue(ago(5), now), false);
  assert.equal(inviteRetryDue(ago(12), now), true);
  assert.equal(inviteRetryDue(ago(30), now), false);
  assert.equal(inviteRetryDue(ago(65), now), true);
  assert.equal(inviteRetryDue(ago(5000), now), false);
});

test("retry clears the failure flag on success and keeps it on failure", async () => {
  const sub = `f630-${Date.now().toString(36)}`;
  const id = await createTenant(sub, "startup", "F630 retry");
  try {
    const failedAt = new Date(Date.now() - 12 * 60_000);
    await prisma.tenant.update({ where: { id }, data: { inviteEmailFailedAt: failedAt } });
    const bad = await retryFailedInvites(new Date(), async () => { throw new Error("smtp down"); });
    assert.ok(bad.failed >= 1);
    let row = await prisma.tenant.findUnique({ where: { id }, select: { inviteEmailFailedAt: true } });
    assert.equal(row!.inviteEmailFailedAt?.getTime(), failedAt.getTime());
    const good = await retryFailedInvites(new Date(), async (p) => { assert.equal(p.tenantId, id); });
    assert.ok(good.sent >= 1);
    row = await prisma.tenant.findUnique({ where: { id }, select: { inviteEmailFailedAt: true } });
    assert.equal(row!.inviteEmailFailedAt, null);
  } finally {
    await purgeTenant(id).catch(() => 0);
    await prisma.tenant.delete({ where: { id } }).catch(() => 0);
  }
});

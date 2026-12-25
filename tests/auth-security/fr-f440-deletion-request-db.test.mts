// F-440: owner deletion request creates exactly one open support ticket and is idempotent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("requestStoreDeletion creates one ticket, then reports already_open", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { requestStoreDeletion, DELETION_REQUEST_SUBJECT } = await import("../../lib/tenant-deletion-request");
  const { withTenantContext } = await import("../../lib/auth-db");
  const run = Date.now().toString(36);
  const t = await createTenant(`f440-${run}`, "standard", `F440 ${run}`);
  try {
    const u = await withTenantContext(t, (tx) => tx.user.create({ data: { tenantId: t, email: `o-${run}@f440.invalid`, name: "Owner", roles: ["tenant_owner"], passwordHash: "x" }, select: { id: true } }));
    const actor = { id: u.id, name: "Owner", email: `o-${run}@f440.invalid` };
    const mail = async () => ({ ok: true }) as never;
    const a = await requestStoreDeletion(t, actor, { mail });
    assert.equal(a.kind, "created");
    const b = await requestStoreDeletion(t, actor, { mail });
    assert.equal(b.kind, "already_open");
    const n = await withTenantContext(t, (tx) => tx.supportTicket.count({ where: { tenantId: t, subject: DELETION_REQUEST_SUBJECT } }));
    assert.equal(n, 1);
  } finally {
    await purgeTenant(t).catch(() => 0);
  }
});

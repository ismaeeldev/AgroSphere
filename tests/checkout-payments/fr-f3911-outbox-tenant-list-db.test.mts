// F-3911 (real Neon, THROWAWAY tenant, purged): the outbox sweep does not visit a hard-deleted tenant; a live tenant is still visited.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { listOutboxTenantIds } = await import("../../lib/notifications/outbox");

const run = Date.now().toString(36);
const live = await createTenant(`f3911a-${run}`, "business", `F3911a ${run}`);
const gone = await createTenant(`f3911b-${run}`, "business", `F3911b ${run}`);
after(async () => { await purgeTenant(live).catch(() => undefined); await purgeTenant(gone).catch(() => undefined); await prisma.$disconnect(); });

test("a hard-deleted tenant is not in the outbox sweep; a live one is", async () => {
  await prisma.tenant.update({ where: { id: gone }, data: { hardDeletedAt: new Date() } });
  const ids = await listOutboxTenantIds();
  assert.ok(ids.includes(live));
  assert.ok(!ids.includes(gone));
});

// F-422 (real Neon, THROWAWAY tenant, purged): a newly created tenant has the low-stock digest ON; the schema and database defaults agree.
import { test } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const R = await import("../helpers/r12i.mts");
test("new tenant default is on", async () => {
  const id = await R.createTenant(`f422-${Date.now().toString(36)}`, "startup", "F422");
  try {
    assert.equal((await prisma.tenant.findUniqueOrThrow({ where: { id }, select: { lowStockEmailDigestEnabled: true } })).lowStockEmailDigestEnabled, true);
    const d = await prisma.$queryRaw<{ column_default: string }[]>`SELECT column_default FROM information_schema.columns WHERE table_name = 'Tenant' AND column_name = 'lowStockEmailDigestEnabled'`;
    assert.equal(d[0].column_default, "true");
  } finally { await R.purgeTenant(id); await prisma.$disconnect(); }
});

// F-3005 (real Neon, THROWAWAY tenant, purged): a late failure from a call that used the OLD key does not mark the owner's NEW key invalid.
// The warning e-mail is replaced by a test notifier, so nothing is sent.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { markKeyStatus } = await import("../../lib/ai/byok/key-service");
const { __setWarningNotifier } = await import("../../lib/ai/byok/warnings");

const run = Date.now().toString(36);
const T = await createTenant(`f3005-${run}`, "business", `F3005 ${run}`);
const sent: unknown[] = [];
__setWarningNotifier({ send: async (...a: unknown[]) => { sent.push(a); } } as never);
after(async () => { __setWarningNotifier(null); await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });

test("a 401 from the old key does not mark the new key (last 4 changed) invalid", async () => {
  await withTenantContext(T, (tx) => tx.tenantAiKey.create({ data: { tenantId: T, provider: "openai", ciphertext: "x", keyVersion: 2, last4: "NEWK", status: "valid" } }));
  const changed = await markKeyStatus(T, "openai", "invalid", "OLDK");
  assert.equal(changed, false);
  const row = await withTenantContext(T, (tx) => tx.tenantAiKey.findUniqueOrThrow({ where: { tenantId_provider: { tenantId: T, provider: "openai" } }, select: { status: true } }));
  assert.equal(row.status, "valid");
  assert.equal(sent.length, 0, "no 'your key was rejected' e-mail");
});

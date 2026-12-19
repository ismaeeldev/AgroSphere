// F-2773 (real Neon, THROWAWAY tenant, purged): a Business store can switch photo diagnosis off. Default on; the settings parser takes only true/false.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { parsePersonaInput } = await import("../../lib/ai/chat/persona");

const run = Date.now().toString(36);
const T = await createTenant(`f2773-${run}`, "business", `F2773 ${run}`);
after(async () => { await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });

test("the switch is on by default and can be turned off in the store's row", async () => {
  const before = await withTenantContext(T, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: T }, select: { diagnosisEnabled: true } }));
  assert.equal(before.diagnosisEnabled, true);
  await prisma.tenant.update({ where: { id: T }, data: { diagnosisEnabled: false } });
  const after1 = await withTenantContext(T, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: T }, select: { diagnosisEnabled: true } }));
  assert.equal(after1.diagnosisEnabled, false);
});

test("the settings parser takes diagnosisEnabled as true or false only", () => {
  const off = parsePersonaInput({ chatbotEnabled: true, chatTone: "friendly", chatAssistantName: "", chatSystemPromptPrefix: "", diagnosisEnabled: false });
  assert.ok(off.ok && (off.data as { diagnosisEnabled?: boolean }).diagnosisEnabled === false);
  const bad = parsePersonaInput({ chatbotEnabled: true, chatTone: "friendly", chatAssistantName: "", chatSystemPromptPrefix: "", diagnosisEnabled: "no" });
  assert.ok(!bad.ok && bad.field === "diagnosisEnabled");
});

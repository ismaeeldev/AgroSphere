// PAY-7 (payment audit 2026-12), real Neon THROWAWAY tenants, purged.
//  (a) automatic payment-recovery reactivation must NOT lift the suspension of a soft-DELETED tenant (voided invoices from the deletion pause
//      reach closeInvoice -> reactivateTenant, which checked only status+reason, so a deleted store could trade again inside its deletion window).
//  (b) an admin plan change must clear a scheduled downgrade (otherwise applyPendingPlanChange later flips the plan to the stale target at period
//      end: an unpaid upgrade, or a silently undone support upgrade). Checked at source level because the route needs a platform session.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { reactivateTenant } = await import("../../lib/tenant-lifecycle");
const run = Date.now().toString(36);
const A = await createTenant(`pay7a-${run}`, "business", `PAY7a ${run}`);
const B = await createTenant(`pay7b-${run}`, "business", `PAY7b ${run}`);
after(async () => { await purgeTenant(A).catch(() => undefined); await purgeTenant(B).catch(() => undefined); await prisma.$disconnect(); });

test("payment recovery does not reactivate a soft-deleted, billing-suspended tenant", async () => {
  await prisma.tenant.update({ where: { id: A }, data: { status: "suspended", suspensionReason: "billing", suspendedAt: new Date(), deletedAt: new Date() } });
  const ok = await reactivateTenant(A, "payment_recovery");
  assert.equal(ok, false);
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: A }, select: { status: true } });
  assert.equal(t.status, "suspended");
});

test("payment recovery still reactivates a normal billing-suspended tenant", async () => {
  await prisma.tenant.update({ where: { id: B }, data: { status: "suspended", suspensionReason: "billing", suspendedAt: new Date(), deletedAt: null } });
  assert.equal(await reactivateTenant(B, "payment_recovery"), true);
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: B }, select: { status: true } });
  assert.equal(t.status, "active");
});

test("admin plan change clears pendingPlan", () => {
  const s = readFileSync(new URL("../../app/api/super-admin/tenants/[id]/update/route.ts", import.meta.url), "utf8");
  assert.match(s, /data\.pendingPlan\s*=\s*null/);
  assert.match(s, /data\.pendingPlanAcknowledgedOverQuota\s*=\s*false/);
});

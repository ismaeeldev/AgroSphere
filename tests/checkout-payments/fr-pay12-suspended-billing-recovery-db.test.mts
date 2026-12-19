// PAY-12 (payment audit 2026-12), real Neon THROWAWAY tenant, purged: a billing-suspended owner must be able to PAY to recover. The suspended
// guard allowed only the exact path /dashboard/billing, but the Subscribe and Manage-billing buttons call routes that declare
// /dashboard/billing/subscribe and /dashboard/billing/portal, so the recovery flow answered 403 tenant_suspended.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { rejectIfTenantSuspended } = await import("../../lib/guards/reject-if-tenant-suspended");
const run = Date.now().toString(36);
const T = await createTenant(`pay12-${run}`, "business", `PAY12 ${run}`);
after(async () => { await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });
const session = () => ({ user: { id: "u", tenantId: T, roles: ["tenant_owner"], isImpersonation: false } }) as never;
const blocked = async (path: string) => { try { await rejectIfTenantSuspended(session(), path); return false; } catch (e) { return (e as { code?: string; message?: string }).message?.includes("suspended") === true || (e as { code?: string }).code === "tenant_suspended"; } };

test("suspended tenant: recovery routes open, everything else money-related stays closed", async () => {
  await prisma.tenant.update({ where: { id: T }, data: { status: "suspended", suspensionReason: "billing", suspendedAt: new Date() } });
  for (const open of ["/dashboard/login", "/dashboard/billing", "/dashboard/billing/subscribe", "/dashboard/billing/portal"]) assert.equal(await blocked(open), false, `${open} must stay reachable`);
  for (const closed of ["/dashboard/billing/stripe/connect", "/api/dashboard/billing/plan", "/dashboard/products", "/dashboard/orders/refund", "/dashboard/billing/subscribe/../orders"]) assert.equal(await blocked(closed), true, `${closed} must stay blocked`);
});

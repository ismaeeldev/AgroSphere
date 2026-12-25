// F-100: approval locks the price the applicant was shown at submit (<= 60 days old, same plan); stale or absent falls back to the live list price.
// One throwaway tenant is reused for every case (the shared database makes purging each tenant slow).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("approval price lock", async () => {
  const { prisma } = await import("../../lib/prisma");
  const run = Date.now().toString(36);
  const id = await createTenant(`f100-${run}`, "standard", `F100 ${run}`);
  try {
    const list = Math.round(Number((await prisma.plan.findUniqueOrThrow({ where: { tier: "standard" }, select: { listPrice: true } })).listPrice) * 100);
    const shown = list + 777; // deliberately different from today's list price
    const approveWith = async (data: Record<string, unknown>) => {
      await prisma.tenant.update({ where: { id }, data: { status: "pending", priceLockedAt: null, lockedPriceMinor: null, customPriceOverride: null, appliedPriceMinor: null, appliedPriceAt: null, ...data } });
      await prisma.tenant.update({ where: { id }, data: { status: "active", priceLockedAt: new Date() } });
      return (await prisma.tenant.findUniqueOrThrow({ where: { id }, select: { lockedPriceMinor: true } })).lockedPriceMinor;
    };
    assert.equal(await approveWith({ appliedPriceMinor: shown, appliedPriceAt: new Date() }), shown, "the price shown at submit is locked");
    assert.equal(await approveWith({ appliedPriceMinor: shown, appliedPriceAt: new Date(Date.now() - 90 * 86_400_000) }), list, "older than 60 days falls back to the live list price");
    assert.equal(await approveWith({}), list, "no recorded price: live list price (unchanged behaviour)");
    assert.equal(await approveWith({ appliedPriceMinor: shown, appliedPriceAt: new Date(), customPriceOverride: 12.5 }), 1250, "a negotiated override still wins");
  } finally { await purgeTenant(id).catch(() => undefined); }
});

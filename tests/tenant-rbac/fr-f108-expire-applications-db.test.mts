// F-108 (real Neon, THROWAWAY tenants, purged): a pending application older than 60 days is closed and its subdomain released; recent ones and active stores are untouched.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const R = await import("../helpers/r12i.mts");
const { expireStaleApplications } = await import("../../lib/applications/expire");
const { EXPIRED_REASON } = await import("../../lib/applications/withdraw");
const made: string[] = [];
const mk = async (tag: string, status: "pending" | "active", ageDays: number) => {
  const sub = `f108-${tag}-${Date.now().toString(36)}`;
  const id = await R.createTenant(sub, "startup", `F108 ${tag}`);
  await prisma.tenant.update({ where: { id }, data: { status, pendingSince: new Date(Date.now() - ageDays * 86_400_000) } });
  made.push(id);
  return { id, sub };
};
after(async () => { for (const id of made) await R.purgeTenant(id); await prisma.$disconnect(); });
describe("F-108 expire stale applications", () => {
  it("closes only old pending ones", async () => {
    const oldP = await mk("old", "pending", 70), newP = await mk("new", "pending", 10), oldActive = await mk("act", "active", 200);
    const n = await expireStaleApplications(new Date(), [oldP.id, newP.id, oldActive.id]);
    assert.equal(n, 1);
    const rows = await prisma.tenant.findMany({ where: { id: { in: [oldP.id, newP.id, oldActive.id] } }, select: { id: true, status: true, rejectionReason: true, subdomain: true } });
    const by = (id: string) => rows.find((r) => r.id === id)!;
    assert.equal(by(oldP.id).status, "rejected");
    assert.equal(by(oldP.id).rejectionReason, EXPIRED_REASON);
    assert.notEqual(by(oldP.id).subdomain, oldP.sub);
    assert.equal(by(newP.id).status, "pending");
    assert.equal(by(oldActive.id).status, "active");
    assert.equal(await expireStaleApplications(new Date(), [oldP.id]), 0, "second run is a no-op");
  });
});

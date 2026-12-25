// F-220 (real Neon, THROWAWAY tenant, purged): old unconfirmed subscribers and old resolved messages are deleted; confirmed ones, open messages and recent rows stay.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { sweepContactData } = await import("../../lib/retention/contact-data");
const fx = await H.seedTenant("business", [10], [5]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const ago = (d: number) => new Date(Date.now() - d * 86_400_000);
describe("F-220 contact data sweep", () => {
  it("deletes only stale pending subscribers and old resolved messages", async () => {
    await withTenantContext(fx.T, async (tx) => {
      const sub = (email: string, status: "pending" | "confirmed", createdAt: Date) => tx.newsletterSubscriber.create({ data: { tenantId: fx.T, email, status, consentText: "consent", createdAt, ...(status === "confirmed" ? { confirmedAt: createdAt } : {}) } });
      await sub("old-pending@x.test", "pending", ago(45)); await sub("new-pending@x.test", "pending", ago(3)); await sub("old-confirmed@x.test", "confirmed", ago(400));
      const msg = (email: string, status: "open" | "resolved", createdAt: Date) => tx.customerMessage.create({ data: { tenantId: fx.T, name: "N", email, subject: "Hi", body: "hello there", status, createdAt } });
      await msg("old-resolved@x.test", "resolved", ago(800)); await msg("old-open@x.test", "open", ago(800)); await msg("new-resolved@x.test", "resolved", ago(10));
    });
    const r = await sweepContactData(new Date(), { tenantId: fx.T });
    assert.deepEqual(r, { subscribers: 1, messages: 1 });
    const left = await withTenantContext(fx.T, async (tx) => ({ s: (await tx.newsletterSubscriber.findMany({ select: { email: true } })).map((x) => x.email).sort(), m: (await tx.customerMessage.findMany({ select: { email: true } })).map((x) => x.email).sort() }));
    assert.deepEqual(left.s, ["new-pending@x.test", "old-confirmed@x.test"]);
    assert.deepEqual(left.m, ["new-resolved@x.test", "old-open@x.test"]);
    assert.deepEqual(await sweepContactData(new Date(), { tenantId: fx.T }), { subscribers: 0, messages: 0 });
  });
});
describe("F-013 pre-sales ticket anonymisation", () => {
  it("anonymises only old resolved pre-sales tickets (throwaway rows removed after)", async () => {
    const { withPlatformContext } = await import("../../lib/auth-db");
    const { anonymizeOldPreSalesTickets } = await import("../../lib/retention/contact-data");
    const mk = (status: "resolved" | "open", ageDays: number) => withPlatformContext((tx) => tx.supportTicket.create({ data: { type: "pre_sales", status, submittedBy: `f013-${status}-${ageDays}@x.test`, subject: "Hi", body: "I have a question about pricing", createdAt: ago(ageDays) } as never, select: { id: true } }));
    const oldRes = await mk("resolved", 800), oldOpen = await mk("open", 800), recentRes = await mk("resolved", 10);
    const ids = [oldRes.id, oldOpen.id, recentRes.id];
    try {
      assert.equal(await anonymizeOldPreSalesTickets(new Date(), ids), 1);
      const rows = await withPlatformContext((tx) => tx.supportTicket.findMany({ where: { id: { in: ids } }, select: { id: true, submittedBy: true, body: true } }));
      const by = (id: string) => rows.find((r) => r.id === id)!;
      assert.equal(by(oldRes.id).submittedBy, "erased");
      assert.equal(by(oldRes.id).body, "[erased]");
      assert.notEqual(by(oldOpen.id).body, "[erased]");
      assert.notEqual(by(recentRes.id).body, "[erased]");
      assert.equal(await anonymizeOldPreSalesTickets(new Date(), ids), 0);
    } finally {
      await withPlatformContext((tx) => tx.$executeRaw`UPDATE "SupportTicket" SET "submittedBy" = 'erased', body = '[erased]' WHERE id = ANY(${ids}::text[])`).catch(() => {});
    }
  });
});

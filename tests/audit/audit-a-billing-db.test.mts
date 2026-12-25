// audit-a: platform dunning / grace / reactivation against real Neon (THROWAWAY tenant, tag auda, purged). No Stripe call, no email: every side effect is injected.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-billing-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withPlatformContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const B = await import("../../lib/stripe/handlers/platform-billing");
const { reactivateTenant } = await import("../../lib/tenant-lifecycle");
const { runGraceSuspension } = await import("../../lib/billing/jobs");

const fx = await H.seedTenant("standard", [10], [10], { connect: false });
await prisma.tenant.update({ where: { id: fx.T }, data: { stripeCustomerId: `cus_audb_${fx.sub}`, ownerEmail: `own@${fx.sub}.example.test` } });
const sent: { suspended?: boolean; graceDaysLeft: number }[] = [];
const T0 = new Date("2026-03-01T10:00:00Z");
const day = (n: number) => new Date(T0.getTime() + n * 86400e3);
const deps = (now: Date) => ({ sendDunning: async (p: never) => { sent.push(p); }, reactivate: reactivateTenant, invalidateCache: async () => {}, graceDays: async () => 7, now: () => now }) as never;
const inv = (id: string, extra: Record<string, unknown> = {}) => ({ id, customer: `cus_audb_${fx.sub}`, amount_due: 5000, amount_paid: 0, currency: "usd", attempt_count: 1, period_start: 1772000000, period_end: 1774600000, ...extra });
const ev = (type: string, obj: unknown, created: Date) => ({ id: "evt_" + Math.random().toString(36).slice(2), type, created: Math.floor(created.getTime() / 1000), data: { object: obj } }) as never;
const status = async () => (await prisma.tenant.findUniqueOrThrow({ where: { id: fx.T }, select: { status: true, suspensionReason: true } }));
const inv_ = async (id: string) => withPlatformContext((tx) => tx.platformInvoice.findUniqueOrThrow({ where: { stripeInvoiceId: id } }));
const grace = (now: Date, days = 7) => runGraceSuspension({ now: () => now, graceDays: async () => days, notify: async () => {}, invalidateCache: async () => {} });

after(async () => {
  await withPlatformContext((tx) => tx.platformInvoice.deleteMany({ where: { tenantId: fx.T } })).catch(() => 0);
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("platform dunning, grace and reactivation (fake clock)", () => {
  it("one reminder per invoice per day; the first failure anchors the grace and later attempts never move it", async () => {
    await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_a"), T0), deps(T0));
    await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_a", { attempt_count: 2 }), new Date(T0.getTime() + 3600e3)), deps(T0));
    assert.equal(sent.length, 1);
    const r = await inv_("in_a");
    assert.equal(r.failedAttempts, 2);
    assert.equal(r.firstPaymentFailedAt?.toISOString(), T0.toISOString());
  });
  it("a success that arrives before a late failure keeps the invoice paid (paid is terminal)", async () => {
    await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_b", { amount_paid: 5000 }), day(2)), deps(T0));
    await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_b"), day(1)), deps(T0));
    assert.equal((await inv_("in_b")).status, "paid");
  });
  it("grace: nothing 1 ms before the boundary, suspends exactly at it", async () => {
    const boundary = day(7);
    assert.deepEqual(await grace(new Date(boundary.getTime() - 1)), { checked: 0, suspended: 0 });
    assert.equal((await status()).status, "active");
    assert.deepEqual(await grace(boundary), { checked: 1, suspended: 1 });
    const s = await status();
    assert.equal(s.status, "suspended");
    assert.equal(s.suspensionReason, "billing");
  });
  it("A-002: a reminder for a later failure while billing-suspended is flagged suspended (no 'stays online' promise)", async () => {
    const before = sent.length;
    await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_c"), day(8)), deps(day(8)));
    assert.equal(sent.length, before + 1);
    assert.equal(sent[sent.length - 1].suspended, true);
  });
  it("paying one of two open invoices does not reactivate; paying the last one does; a replayed failure of a paid invoice is ignored", async () => {
    await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_a", { amount_paid: 5000 }), day(9)), deps(T0));
    assert.equal((await status()).status, "suspended");
    await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_c", { amount_paid: 5000 }), day(9)), deps(T0));
    assert.equal((await status()).status, "active");
    const n = sent.length;
    await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_c"), day(10)), deps(T0));
    assert.equal(sent.length, n, "no reminder for an already paid invoice");
    assert.equal((await inv_("in_c")).status, "paid");
  });
  it("a tightened grace period applies to a tenant that is already mid-grace; voiding the invoice reactivates", async () => {
    await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_d"), day(11)), deps(T0));
    assert.deepEqual(await grace(new Date(day(12).getTime() + 12 * 3600e3), 1), { checked: 1, suspended: 1 });
    await B.handleInvoiceVoided(ev("invoice.voided", inv("in_d"), day(13)), deps(T0));
    assert.equal((await status()).status, "active");
  });
});

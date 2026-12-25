// audit-a: notification outbox / Inngest-failure fault injection against real Neon (THROWAWAY tenant, tag auda, purged). Inngest and every email sender are injected fakes.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-outbox-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { inngest } = await import("../../lib/inngest/client");
const { enqueueOrderStatusNotification, enqueueStaffOrderAlert } = await import("../../lib/orders/notifications");
const outbox = await import("../../lib/notifications/outbox");

const fx = await H.seedTenant("business", [10], [10], { connect: false });
let inngestDown = true;
const sendLog: unknown[] = [];
(inngest as unknown as { send: unknown }).send = async (e: unknown) => {
  if (inngestDown) throw new Error("inngest unreachable");
  sendLog.push(e);
  return { ids: ["x"] };
};
const rows = () => withTenantContext(fx.T, (tx) => tx.notificationOutbox.findMany({ where: { tenantId: fx.T }, orderBy: { createdAt: "asc" } }));

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("Inngest down: nothing is lost, nothing is duplicated", () => {
  it("a failed enqueue is parked in the outbox once (deterministic dedupe key), even if the transition is notified twice", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_confirmed", total: 10 });
    assert.equal(await enqueueOrderStatusNotification({ orderId: o.id, tenantId: fx.T, status: "shipped" }), false);
    assert.equal(await enqueueOrderStatusNotification({ orderId: o.id, tenantId: fx.T, status: "shipped" }), false);
    const r = (await rows()).filter((x) => x.kind === "order_status");
    assert.equal(r.length, 1);
    assert.equal(r[0].status, "pending");
    assert.equal(r[0].dedupeKey, `order-status:${o.id}:shipped`);
  });
  it("the retry job re-sends with the SAME event id once Inngest is back, marks it sent, and never sends it twice (2 racing workers)", async () => {
    inngestDown = false;
    const sent: { id: string; name: string }[] = [];
    const send = async (e: { id: string; name: string }) => { sent.push(e); };
    const now = new Date(Date.now() + 1000);
    const [a, b] = await Promise.all([outbox.processOutboxForTenant(fx.T, now, send as never), outbox.processOutboxForTenant(fx.T, now, send as never)]);
    assert.equal(a.sent + b.sent, 1, "claimed by exactly one worker");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].name, "order/status-changed.v1");
    assert.ok(sent[0].id.startsWith("order-status:"), "the dedupe key doubles as the Inngest event id (native dedup)");
    assert.equal((await rows()).filter((x) => x.kind === "order_status")[0].status, "sent");
  });
  it("a permanently failing send backs off exponentially and gives up after 8 attempts with an audit row; a staff alert is parked too", async () => {
    inngestDown = true;
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_confirmed", total: 10 });
    await enqueueStaffOrderAlert({ orderId: o.id, tenantId: fx.T, kind: "customer_cancelled" });
    const row0 = (await rows()).find((x) => x.kind === "staff_alert")!;
    assert.equal(row0.status, "pending");
    const failing = async () => { throw new Error("still down"); };
    let t = Date.now() + 1000;
    const delays: number[] = [];
    for (let i = 0; i < 8; i++) {
      await outbox.processOutboxForTenant(fx.T, new Date(t), failing as never);
      const cur = (await rows()).find((x) => x.id === row0.id)!;
      delays.push(cur.nextAttemptAt.getTime() - t);
      t = cur.nextAttemptAt.getTime() + 1000;
    }
    const final = (await rows()).find((x) => x.id === row0.id)!;
    assert.equal(final.status, "failed");
    assert.equal(final.attempts, 8);
    assert.ok(delays[1] > delays[0] && delays[2] > delays[1], `exponential backoff ${JSON.stringify(delays)}`);
    assert.equal(await withTenantContext(fx.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.T, targetId: row0.id, action: "notification_outbox_gave_up" } })), 1);
    const again = await outbox.processOutboxForTenant(fx.T, new Date(t + 86400e3), failing as never);
    assert.equal(again.due, 0, "a failed row is never picked up again");
  });
});

describe("Resend down: transactional emails (refund / dispute) survive", () => {
  it("enqueueEmailInTx is idempotent; a failed immediate delivery leaves the row pending with a back-off; a later success marks it sent; racing deliveries send once", async () => {
    const key = `audit-refund-email:${fx.sub}`;
    const payload = { orderId: "o1", customerEmail: "c@x.invalid" };
    await withTenantContext(fx.T, async (tx) => {
      await outbox.enqueueEmailInTx(tx, { tenantId: fx.T, kind: "refund_email", dedupeKey: key, payload });
      await outbox.enqueueEmailInTx(tx, { tenantId: fx.T, kind: "refund_email", dedupeKey: key, payload });
    });
    assert.equal((await rows()).filter((x) => x.dedupeKey === key).length, 1);
    let fail = true;
    let calls = 0;
    const send = async () => { calls++; if (fail) throw new Error("resend 500"); };
    assert.equal(await outbox.deliverQueuedEmailNow(fx.T, key, send), false);
    let r = (await rows()).find((x) => x.dedupeKey === key)!;
    assert.equal(r.status, "pending");
    assert.equal(r.attempts, 1);
    assert.ok(r.nextAttemptAt.getTime() > Date.now() + 30_000, "backed off");
    // the retry job picks it up later and delivers
    fail = false;
    const res = await outbox.processOutboxForTenant(fx.T, new Date(Date.now() + 3600e3), undefined, (async () => { calls++; }) as never);
    assert.equal(res.sent, 1);
    r = (await rows()).find((x) => x.dedupeKey === key)!;
    assert.equal(r.status, "sent");
    const key2 = key + ":2";
    await withTenantContext(fx.T, (tx) => outbox.enqueueEmailInTx(tx, { tenantId: fx.T, kind: "dispute_email", dedupeKey: key2, payload: { a: 1 } }));
    let sends = 0;
    const slow = async () => { sends++; await new Promise((r) => setTimeout(r, 300)); };
    const out = await Promise.all([outbox.deliverQueuedEmailNow(fx.T, key2, slow), outbox.deliverQueuedEmailNow(fx.T, key2, slow), outbox.deliverQueuedEmailNow(fx.T, key2, slow)]);
    assert.equal(sends, 1, "exactly one concurrent delivery");
    assert.equal(out.filter(Boolean).length >= 1, true);
    assert.equal(calls >= 2, true);
  });
});

// F-3910 (real Neon): the 30-day purge removes processed events only; an unprocessed old event stays and is counted as stuck. Uses unique ids and removes them.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withPlatformContext } = await import("../../lib/auth-db");
const { purgeExpiredStripeWebhookEventsNow, countStuckStripeWebhookEvents } = await import("../../lib/inngest/functions/purge-stripe-webhook-events");
const tag = `evt_f3910_${Date.now().toString(36)}`;
const old = new Date(Date.now() - 40 * 86_400_000);
const ids = [`${tag}_done`, `${tag}_stuck`];
after(async () => { await withPlatformContext((tx) => tx.stripeWebhookEvent.deleteMany({ where: { id: { in: ids } } })); await prisma.$disconnect(); });
describe("F-3910 webhook purge", () => {
  it("keeps an unprocessed 40-day-old event, deletes the processed one, counts the stuck one", async () => {
    await withPlatformContext((tx) => tx.stripeWebhookEvent.createMany({ data: [
      { id: ids[0], type: "charge.refunded", receivedAt: old, processedAt: old },
      { id: ids[1], type: "charge.refunded", receivedAt: old, processedAt: null },
    ] }));
    const before = await countStuckStripeWebhookEvents();
    assert.ok(before >= 1);
    await purgeExpiredStripeWebhookEventsNow();
    const left = await withPlatformContext((tx) => tx.stripeWebhookEvent.findMany({ where: { id: { in: ids } }, select: { id: true } }));
    assert.deepEqual(left.map((r) => r.id), [ids[1]]);
  });
});

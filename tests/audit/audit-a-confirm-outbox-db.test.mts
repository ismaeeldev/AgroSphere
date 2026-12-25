// audit-a A-016: the order confirmation email and the oversold staff alert survive a Resend outage (durable outbox, retried by the 5-minute job).
// Real Neon, THROWAWAY tenant (tag auda, purged). Resend and Inngest are fakes.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-confirm-outbox-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { processOutboxForTenant } = await import("../../lib/notifications/outbox");
const { resend } = await import("../../lib/resend");
const { inngest } = await import("../../lib/inngest/client");

(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
let down = true;
const sent: { to: unknown; subject: string }[] = [];
(resend.emails as unknown as { send: unknown }).send = async (p: { to: unknown; subject: string }) => {
  if (down) throw new Error("resend unreachable");
  sent.push({ to: p.to, subject: p.subject });
  return { data: { id: "x" }, error: null };
};
const fx = await H.seedTenant("business", [10], [1], { connect: false });
const rows = () => withTenantContext(fx.T, (tx) => tx.notificationOutbox.findMany({ where: { tenantId: fx.T } }));

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("A-016 order confirmation + oversold alert are durable", () => {
  it("Resend down: both parked once (replay does not duplicate); Resend back: the retry job delivers them and marks them sent", async () => {
    // stock 1, two paid orders of 1 each: the second is oversold
    const a = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 });
    const b = await H.mkOrder(fx, fx.c2, [[0, 1]], { total: 10 });
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(a.id, a.session, `pi_${fx.sub}_a`, 1000)));
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(b.id, b.session, `pi_${fx.sub}_b`, 1000)));
    const parked = await rows();
    const kinds = parked.map((r) => r.kind).sort();
    assert.deepEqual(kinds, ["order_confirmation_email", "order_confirmation_email", "oversold_alert_email"]);
    assert.ok(parked.every((r) => r.status === "pending"));
    down = false;
    const res = await processOutboxForTenant(fx.T, new Date(Date.now() + 60_000));
    assert.equal(res.sent, 3);
    assert.ok((await rows()).every((r) => r.status === "sent"));
    assert.ok(sent.length >= 3);
  });
});

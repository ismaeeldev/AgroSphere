// audit-a: Stripe webhook RECEIVE side (signature, dedup, replay, ordering of side effects). No DB, no network: every dependency is injected.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-webhook.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

const { receiveStripeWebhook, ACCEPTED_EVENT_TYPES, REENQUEUE_AFTER_MS } = await import("../../lib/stripe/webhook");
const { stripeEventHandlers } = await import("../../lib/stripe/webhook-router");

const SECRET = "whsec_audita_platform";
const CONNECT_SECRET = "whsec_audita_connect";

function signed(event: Record<string, unknown>, secret = SECRET, tOffsetSec = 0) {
  const payload = JSON.stringify(event);
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret, timestamp: Math.floor(Date.now() / 1000) + tOffsetSec });
  return { payload, header };
}
const ev = (id: string, type = "checkout.session.completed", extra: Record<string, unknown> = {}) => ({ id, object: "event", type, created: Math.floor(Date.now() / 1000), livemode: false, data: { object: { id: "cs_1" } }, ...extra });

function deps(over: Record<string, unknown> = {}) {
  const store = new Map<string, { processedAt: Date | null; receivedAt: Date }>();
  const calls = { insert: 0, enqueue: [] as { id: string; retryKey?: string }[], deleted: [] as string[] };
  const d = {
    webhookSecret: SECRET,
    connectWebhookSecret: CONNECT_SECRET,
    expectedLivemode: false as boolean | null,
    now: () => new Date(),
    insertEvent: async (e: { id: string }) => {
      calls.insert++;
      if (store.has(e.id)) return false;
      store.set(e.id, { processedAt: null, receivedAt: new Date() });
      return true;
    },
    deleteEvent: async (id: string) => { calls.deleted.push(id); store.delete(id); },
    findEvent: async (id: string) => store.get(id) ?? null,
    enqueue: async (e: { id: string }, retryKey?: string) => { calls.enqueue.push({ id: e.id, retryKey }); },
    ...over,
  };
  return { d: d as never, calls, store };
}

describe("signature and framing", () => {
  it("no secret configured -> 500 webhook_not_configured", async () => {
    const { d } = deps({ webhookSecret: undefined, connectWebhookSecret: undefined });
    const old = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET];
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    try {
      assert.deepEqual(await receiveStripeWebhook("{}", "t=1,v1=x", d), { status: 500, error: "webhook_not_configured" });
    } finally {
      if (old[0]) process.env.STRIPE_WEBHOOK_SECRET = old[0];
      if (old[1]) process.env.STRIPE_CONNECT_WEBHOOK_SECRET = old[1];
    }
  });
  it("missing / wrong / tampered / stale / future signatures are rejected with 400 BEFORE any dedup write", async () => {
    const { d, calls } = deps();
    const good = signed(ev("evt_1"));
    assert.deepEqual(await receiveStripeWebhook(good.payload, null, d), { status: 400, error: "missing_signature" });
    assert.deepEqual(await receiveStripeWebhook(good.payload, "garbage", d), { status: 400, error: "invalid_signature" });
    assert.deepEqual(await receiveStripeWebhook(good.payload, signed(ev("evt_1"), "whsec_other").header, d), { status: 400, error: "invalid_signature" });
    assert.deepEqual(await receiveStripeWebhook(good.payload.replace("cs_1", "cs_2"), good.header, d), { status: 400, error: "invalid_signature" }, "body tampered after signing");
    assert.deepEqual(await receiveStripeWebhook(...(Object.values(signed(ev("evt_1"), SECRET, -600)) as [string, string]), d), { status: 400, error: "invalid_signature" }, "10 minutes old");
    const fut = signed(ev("evt_1"), SECRET, 600);
    assert.deepEqual(await receiveStripeWebhook(fut.payload, fut.header, d), { status: 400, error: "invalid_signature" }, "10 minutes in the future");
    assert.equal(calls.insert, 0);
    assert.equal(calls.enqueue.length, 0);
  });
  it("a payload signed with the Connect secret is accepted too; one without id/type is 400 malformed_event", async () => {
    const { d, calls } = deps();
    const c = signed(ev("evt_c1", "account.updated"), CONNECT_SECRET);
    assert.deepEqual(await receiveStripeWebhook(c.payload, c.header, d), { status: 200, result: "enqueued" });
    assert.equal(calls.enqueue.length, 1);
    const bad = signed({ object: "event", data: {} });
    assert.deepEqual(await receiveStripeWebhook(bad.payload, bad.header, d), { status: 400, error: "malformed_event" });
  });
});

describe("allowlist, livemode and dedup", () => {
  it("event types outside the allowlist and a livemode mismatch are acked 200 'ignored' and store nothing", async () => {
    const { d, calls } = deps();
    for (const e of [ev("evt_x1", "customer.created"), ev("evt_x2", "payment_intent.succeeded"), ev("evt_x3", "checkout.session.completed", { livemode: true })]) {
      const s = signed(e);
      assert.deepEqual(await receiveStripeWebhook(s.payload, s.header, d), { status: 200, result: "ignored" });
    }
    assert.equal(calls.insert, 0);
  });
  it("the allowlist equals the handler registry (nothing accepted without a handler, nothing handled but dropped)", () => {
    assert.deepEqual([...ACCEPTED_EVENT_TYPES].sort(), Object.keys(stripeEventHandlers).sort());
  });
  it("a replay of a processed event is 'duplicate' (no second enqueue); an old unprocessed duplicate is re-enqueued under a new job id", async () => {
    const { d, calls, store } = deps();
    const s = signed(ev("evt_d1"));
    assert.deepEqual(await receiveStripeWebhook(s.payload, s.header, d), { status: 200, result: "enqueued" });
    assert.deepEqual(await receiveStripeWebhook(s.payload, s.header, d), { status: 200, result: "duplicate" }, "fresh and unprocessed: still a duplicate");
    store.get("evt_d1")!.processedAt = new Date();
    assert.deepEqual(await receiveStripeWebhook(s.payload, s.header, d), { status: 200, result: "duplicate" });
    assert.equal(calls.enqueue.length, 1);
    store.set("evt_d2", { processedAt: null, receivedAt: new Date(Date.now() - REENQUEUE_AFTER_MS - 1000) });
    const s2 = signed(ev("evt_d2"));
    assert.deepEqual(await receiveStripeWebhook(s2.payload, s2.header, d), { status: 200, result: "re-enqueued" });
    assert.ok(calls.enqueue.at(-1)!.retryKey);
  });
  it("20 concurrent deliveries of the same event enqueue exactly once", async () => {
    const { d, calls } = deps();
    const s = signed(ev("evt_race"));
    const rs = await Promise.all(Array.from({ length: 20 }, () => receiveStripeWebhook(s.payload, s.header, d)));
    assert.equal(rs.filter((r) => r.status === 200 && "result" in r && r.result === "enqueued").length, 1);
    assert.equal(calls.enqueue.length, 1);
  });
  it("enqueue failure removes the dedup row and answers 500 (so Stripe redelivers); a dedup-store failure is a 500 too", async () => {
    const a = deps({ enqueue: async () => { throw new Error("inngest down"); } });
    const s = signed(ev("evt_f1"));
    assert.deepEqual(await receiveStripeWebhook(s.payload, s.header, a.d), { status: 500, error: "enqueue_failed" });
    assert.deepEqual(a.calls.deleted, ["evt_f1"]);
    assert.equal(a.store.has("evt_f1"), false);
    const b = deps({ insertEvent: async () => { throw new Error("db down"); } });
    assert.deepEqual(await receiveStripeWebhook(s.payload, s.header, b.d), { status: 500, error: "dedup_failed" });
  });
});

describe("route", () => {
  it("rejects a declared body over 1 MB with 413 before reading it", async () => {
    const { POST } = await import("../../app/api/webhooks/stripe/route");
    const { NextRequest } = await import("next/server");
    const res = await POST(new NextRequest("http://localhost/api/webhooks/stripe", { method: "POST", headers: { "content-length": String(2_000_000), "stripe-signature": "t=1,v1=x" }, body: "{}" }));
    assert.equal(res.status, 413);
  });
});

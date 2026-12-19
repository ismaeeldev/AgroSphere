// F-1696: hard bounces and complaints suppress an address; the send wrapper skips it; webhook rejects bad signatures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { suppressionFromEvent } from "../../lib/email-suppression";
test("event rules", () => {
  const ev = (type: string, bounceType?: string, to: unknown = ["Jo@Example.com", " jo@example.com "]) => ({ type, data: { to, ...(bounceType ? { bounce: { type: bounceType } } : {}) } });
  assert.deepEqual(suppressionFromEvent(ev("email.bounced", "Permanent")), { emails: ["jo@example.com"], reason: "bounced" });
  assert.equal(suppressionFromEvent(ev("email.bounced", "Transient")), null, "soft bounces never suppress");
  assert.equal(suppressionFromEvent(ev("email.bounced", "Undetermined")), null);
  assert.deepEqual(suppressionFromEvent(ev("email.complained")), { emails: ["jo@example.com"], reason: "complained" });
  for (const t of ["email.delivered", "email.opened", "email.delivery_delayed", "email.sent"]) assert.equal(suppressionFromEvent(ev(t)), null, t);
  assert.equal(suppressionFromEvent(ev("email.complained", undefined, "nope")), null);
  assert.equal(suppressionFromEvent(ev("email.complained", undefined, ["not-an-email"])), null);
});
test("record, check, filter and skip on send; webhook guards", async () => {
  const { recordSuppressions, isSuppressed, filterSuppressed, clearSuppressionCacheForTests } = await import("../../lib/email-suppression");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { resend } = await import("../../lib/resend");
  const bad = `f1696-bounce-${Date.now().toString(36)}@f1696.invalid`;
  const good = `f1696-ok-${Date.now().toString(36)}@f1696.invalid`;
  try {
    assert.equal(await isSuppressed(bad), false);
    assert.equal(await recordSuppressions([bad], "bounced", "bounce:General"), 1);
    clearSuppressionCacheForTests();
    assert.equal(await isSuppressed(bad.toUpperCase()), true, "case-insensitive");
    const f = await filterSuppressed([bad, `Name <${bad}>`, good]);
    assert.deepEqual(f.send, [good]);
    assert.equal(f.skipped.length, 2);
    const r = await resend.emails.send({ from: "x@f1696.invalid", to: bad, subject: "never sent", html: "<p>x</p>" });
    assert.equal(r.data?.id, "suppressed", "a fully suppressed send never reaches the provider");
    assert.equal(r.error, null);
    // webhook
    const route = await import("../../app/api/webhooks/resend/route");
    delete process.env.RESEND_WEBHOOK_SECRET;
    assert.equal((await route.POST(new Request("http://x/api/webhooks/resend", { method: "POST", body: "{}" }) as never)).status, 501);
    process.env.RESEND_WEBHOOK_SECRET = "whsec_" + Buffer.from("test-secret-key-1234567890").toString("base64");
    assert.equal((await route.POST(new Request("http://x/api/webhooks/resend", { method: "POST", body: "{}", headers: { "svix-id": "msg_1", "svix-timestamp": String(Math.floor(Date.now() / 1000)), "svix-signature": "v1,AAAA" } }) as never)).status, 400);
  } finally {
    await withPlatformContext((tx) => tx.emailSuppression.deleteMany({ where: { email: { in: [bad.toLowerCase(), good.toLowerCase()] } } })).catch(() => undefined);
  }
});
test("a correctly signed permanent-bounce event suppresses the address", async () => {
  const { createHmac } = await import("node:crypto");
  const { isSuppressed, clearSuppressionCacheForTests } = await import("../../lib/email-suppression");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const route = await import("../../app/api/webhooks/resend/route");
  const keyBytes = Buffer.from("another-test-secret-key-0987654321");
  process.env.RESEND_WEBHOOK_SECRET = "whsec_" + keyBytes.toString("base64");
  const addr = `f1696-signed-${Date.now().toString(36)}@f1696.invalid`;
  const body = JSON.stringify({ type: "email.bounced", created_at: new Date().toISOString(), data: { email_id: "e1", message_id: "m1", from: "a@b.c", to: [addr], subject: "s", created_at: new Date().toISOString(), bounce: { type: "Permanent", subType: "General", message: "no such user" } } });
  const id = "msg_f1696"; const ts = String(Math.floor(Date.now() / 1000));
  const sig = "v1," + createHmac("sha256", keyBytes).update(`${id}.${ts}.${body}`).digest("base64");
  try {
    const res = await route.POST(new Request("http://x/api/webhooks/resend", { method: "POST", body, headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": sig } }) as never);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { received: true, suppressed: 1 });
    clearSuppressionCacheForTests();
    assert.equal(await isSuppressed(addr), true);
  } finally {
    await withPlatformContext((tx) => tx.emailSuppression.deleteMany({ where: { email: addr.toLowerCase() } })).catch(() => undefined);
  }
});

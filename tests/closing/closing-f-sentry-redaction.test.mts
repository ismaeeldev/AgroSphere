/* eslint-disable @typescript-eslint/no-explicit-any -- fake Sentry */
// Closing pass F item 8: Sentry/error-reporting path uses redact() and drops Prisma call arguments. Pure unit test (no DB/network).
// Run: npx tsx tests/closing/closing-f-sentry-redaction.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_SECRET ??= "x".repeat(32);
const { initObservability, scrubEvent } = await import("../../lib/observability/sentry");
const { redact, logServerError } = await import("../../lib/error-reporting");

const PRISMA_MSG =
  "\nInvalid `prisma.order.create()` invocation in\n/app/lib/x.ts:10:5\n\n  7 data: {\n  8   shippingAddress: { fullName: \"Jane Farmer\", phone: \"+15551234567\", line1: \"12 Secret Lane\" },\n  9   notes: \"my chat text about dosage\"\n→ 10 })\n\nUnique constraint failed on the fields: (`checkoutIdempotencyKey`)";

describe("Sentry / error reporting redaction", () => {
  it("redact() drops Prisma arguments but keeps the operation and the final error paragraph", () => {
    const r = redact(PRISMA_MSG);
    assert.ok(!r.includes("Jane Farmer") && !r.includes("12 Secret Lane") && !r.includes("+15551234567") && !r.includes("chat text"));
    assert.ok(r.includes("prisma.order.create()") && r.includes("Unique constraint failed"));
  });
  it("init wires beforeSend AND beforeSendTransaction through the scrubber (sendDefaultPii off)", async () => {
    let cfg: any;
    const sentry = { init: (c: any) => { cfg = c; }, withScope: (fn: any) => fn({ setTag() {}, setExtra() {} }), captureException() {} };
    assert.equal(await initObservability({ sentry: sentry as any, env: { SENTRY_DSN: "https://k@o0.ingest.sentry.io/1" } }), true);
    assert.equal(cfg.sendDefaultPii, false);
    const ev = () => ({
      message: "failed for farmer@example.com sk_test_" + "abcdefghijklmnop",
      exception: { values: [{ value: PRISMA_MSG, stacktrace: { frames: [{ vars: { password: "hunter2" } }] } }] },
      request: { url: "https://acme.example.com/reset?token=SECRETTOKEN", cookies: { s: "1" }, headers: { authorization: "Bearer abc" }, data: { email: "a@b.co" }, query_string: "token=SECRETTOKEN" },
      user: { email: "u@x.com", id: "1" },
      extra: { note: "mail me at someone@else.org" },
    });
    for (const hook of [cfg.beforeSend, cfg.beforeSendTransaction]) {
      const out = hook(ev());
      const json = JSON.stringify(out);
      for (const leak of ["farmer@example.com", "sk_test_" + "abcdefghijklmnop", "Jane Farmer", "12 Secret Lane", "SECRETTOKEN", "hunter2", "u@x.com", "someone@else.org", "Bearer abc"]) assert.ok(!json.includes(leak), `leaked ${leak}`);
      assert.equal(out.user, undefined);
      assert.equal(out.request.cookies, undefined);
      assert.equal(out.request.data, undefined);
      assert.ok(out.exception.values[0].value.includes("[arguments omitted]"));
    }
  });
  it("the server error logger redacts message and stack (same redact path)", () => {
    const err = Object.assign(new Error(PRISMA_MSG + " mail farmer@example.com"), { name: "PrismaClientKnownRequestError", code: "P2002" });
    const line = logServerError(err, { requestId: "r1", route: "/api/x", method: "POST", tenantId: "t1" });
    assert.ok(!line.includes("Jane Farmer") && !line.includes("farmer@example.com") && !line.includes("12 Secret Lane"));
  });
  it("scrubEvent is idempotent", () => {
    const once = scrubEvent({ message: "a@b.co" } as any);
    assert.deepEqual(scrubEvent(structuredClone(once)), once);
  });
});

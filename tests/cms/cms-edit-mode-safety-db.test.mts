/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// 17.10 step 10.5 (behavioural half): REAL storefront mutation handlers on a THROWAWAY tenant. A request carrying Sec-Fetch-Dest: iframe or
// X-Editor-Canvas: 1 gets 403 editor_mutation_blocked with ZERO side effects (row counts unchanged, no email, no Stripe call); the same
// request without those headers still behaves as before. Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/cms/cms-edit-mode-safety-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const mails = await H.captureEmails();
const stripe = await H.installFakeStripe();
const fx = await H.seedTenant("business", [10], [50]);
after(async () => { await H.purgeAll(fx.T).catch(() => undefined); });
const mods: Record<string, any> = {
  newsletter: await import("../../app/api/storefront/newsletter/route"),
  signup: await import("../../app/api/customer/signup/route"),
  checkout: await import("../../app/api/storefront/checkout/create-session/route"),
  contact: await import("../../app/api/storefront/contact-messages/route"),
  login: await import("../../app/api/customer/login/route"),
  cartMerge: await import("../../app/api/customer/cart/merge/route"),
  reset: await import("../../app/api/auth/reset-password/request/route"),
};
const counts = () => withTenantContext(fx.T, async (tx: any) => ({
  orders: await tx.order.count(), users: await tx.user.count(), news: await tx.newsletterSubscriber.count(), outbox: await tx.notificationOutbox.count(),
}));
const go = (mod: string, body: unknown, headers: Record<string, string> = {}) => isolated(() => call(mods[mod], { method: "POST", tenantId: fx.T, subdomain: fx.sub, body, headers }));
const CASES: [string, unknown][] = [
  ["newsletter", { email: "edit-safety@audita.invalid", consent: true }],
  ["signup", { name: "Edit Safety", email: "edit-safety-signup@audita.invalid", password: "Zq7!vRk2#mLp9xW" }],
  ["checkout", { shippingAddress: H.ADDR }],
  ["contact", { name: "A", email: "edit-safety@audita.invalid", message: "hello there, this is a test" }],
  ["login", { email: "edit-safety@audita.invalid", password: "Zq7!vRk2#mLp9xW" }],
  ["cartMerge", { items: [] }],
  ["reset", { email: "edit-safety@audita.invalid" }],
];

describe("editor-canvas mutations are refused with zero side effects", () => {
  for (const [name, body] of CASES) {
    for (const hdr of [{ "sec-fetch-dest": "iframe" }, { "x-editor-canvas": "1" }]) {
      it(`${name} with ${Object.keys(hdr)[0]} -> 403, nothing written`, async () => {
        const before = await counts(); const m0 = mails.length; const s0 = stripe.length;
        const r = await go(name, body, hdr);
        assert.equal(r.status, 403);
        assert.equal((r.json as any).error, "editor_mutation_blocked");
        assert.deepEqual(await counts(), before);
        assert.equal(mails.length, m0, "no email");
        assert.equal(stripe.length, s0, "no Stripe call");
      });
    }
  }
  it("blocked even when the Origin is wrong or the body is garbage (checked before any other work)", async () => {
    const r = await isolated(() => call(mods.newsletter, { method: "POST", tenantId: fx.T, subdomain: fx.sub, origin: "http://evil.example", body: "x", headers: { "sec-fetch-dest": "iframe" } }));
    assert.equal(r.status, 403); assert.equal((r.json as any).error, "editor_mutation_blocked");
  });
});
describe("the same requests without the editor headers behave as before", () => {
  it("newsletter subscribe still works (202, one subscriber row)", async () => {
    const before = await counts();
    const r = await go("newsletter", CASES[0][1]);
    assert.equal(r.status, 202);
    assert.equal((await counts()).news, before.news + 1);
  });
  it("signup still creates the account (not 403) and sends the verification email", async () => {
    const before = await counts(); const m0 = mails.length;
    const r = await go("signup", CASES[1][1]);
    assert.notEqual(r.status, 403);
    assert.ok(r.status < 300, `signup ${r.status} ${JSON.stringify(r.json)}`);
    assert.equal((await counts()).users, before.users + 1);
    assert.ok(mails.length > m0);
  });
  it("an ordinary Sec-Fetch-Dest: empty fetch (not the canvas) is not blocked", async () => {
    const r = await go("contact", CASES[3][1], { "sec-fetch-dest": "empty" });
    assert.notEqual((r.json as any).error, "editor_mutation_blocked");
  });
});

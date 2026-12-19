// SF3 newsletter: REAL route handlers against real Neon with two throwaway tenants (tag sf3n), the Resend send stubbed (no mail leaves).
// Covers: double opt-in states, generic (non-enumerating) responses, honeypot, validation, consent proof, hashed tokens, single use,
// expiry, stateless unsubscribe (tamper / cross-tenant), tenant isolation + RLS, dashboard role gate, export (BOM, audit), delete.
// Run: npx tsx --env-file=.env.local tests/storefront/sf3-newsletter-db.test.mts
process.env.TRUST_PROXY = "1";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { resend } = await import("../../lib/resend");
const svc = await import("../../lib/newsletter/service");
const shared = await import("../../lib/newsletter/shared");

const sent: { to: string; subject: string; html: string }[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(resend.emails as any).send = async (p: { to: string; subject: string; html: string }) => {
  sent.push(p);
  return { data: { id: "stub" }, error: null };
};

const run = Date.now().toString(36);
const subA = `sf3n-a-${run}`;
const subB = `sf3n-b-${run}`;
let A = "";
let B = "";
const ownerA = `sf3n_owner_${run}`;
let ipN = 0;
const freshIp = () => `10.${(ipN >> 8) & 255}.${ipN++ & 255}.${Math.floor(Math.random() * 250) + 1}`;

async function pub(path: string, tenantId: string, subdomain: string, body: unknown, opts: { origin?: string | null; ip?: string } = {}) {
  const mod = await import(`../app/api/storefront/newsletter${path}/route`);
  const headers: Record<string, string> = { "x-tenant-id": tenantId, "x-tenant-subdomain": subdomain, "content-type": "application/json", "x-forwarded-for": opts.ip ?? freshIp() };
  if (opts.origin !== null) headers.origin = opts.origin ?? `http://${subdomain}.localhost:3000`;
  const req = new NextRequest(`http://${subdomain}.localhost:3000/api/storefront/newsletter${path}`, { method: "POST", headers, body: JSON.stringify(body) } as never);
  const res: Response = await mod.POST(req, { params: Promise.resolve({}) });
  return { status: res.status, json: (await res.clone().json().catch(() => ({}))) as Record<string, unknown> };
}
const subscribe = (tenant: "A" | "B", email: string, extra: Record<string, unknown> = {}, opts?: Parameters<typeof pub>[4]) =>
  pub("", tenant === "A" ? A : B, tenant === "A" ? subA : subB, { email, consent: true, ...extra }, opts);
const rawTokenFrom = (html: string) => decodeURIComponent(/token=([^"&]+)/.exec(html)![1]);
const rowOf = (tenantId: string, email: string) => withTenantContext(tenantId, (tx) => tx.newsletterSubscriber.findFirst({ where: { tenantId, email } }));
const email = (n: string) => `sf3n-${n}-${run}@example.test`;

before(async () => {
  A = await createTenant(subA, "startup", "sf3n A");
  B = await createTenant(subB, "standard", "sf3n B");
  await withTenantContext(A, (tx) => tx.user.create({ data: { id: ownerA, tenantId: A, roles: ["tenant_owner"], name: "sf3n owner", email: `${ownerA}@example.test`, passwordHash: "x" } }));
});
after(async () => {
  actAs(null);
  if (A) await purgeTenant(A);
  if (B) await purgeTenant(B);
  assert.equal(await prisma.tenant.count({ where: { subdomain: { startsWith: "sf3n-" } } }), 0, "throwaway tenants removed");
  assert.equal(await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int n FROM "NewsletterSubscriber" WHERE "tenantId" IN (${A}, ${B})`.then((r) => r[0].n), 0, "no subscriber rows left");
  await prisma.$disconnect();
});

describe("pure helpers", () => {
  it("consent text names the store and falls back", () => {
    assert.match(shared.consentTextFor("Green Acres"), /Green Acres/);
    assert.match(shared.consentTextFor("   "), /this store/);
  });
  it("unsubscribe tokens are tenant bound and tamper proof", () => {
    const t = svc.signUnsubscribeToken("tenantA", "sub1");
    assert.equal(svc.parseUnsubscribeToken("tenantA", t), "sub1");
    assert.equal(svc.parseUnsubscribeToken("tenantB", t), null);
    assert.equal(svc.parseUnsubscribeToken("tenantA", t.replace("sub1", "sub2")), null);
    assert.equal(svc.parseUnsubscribeToken("tenantA", "sub1.zz"), null);
    assert.equal(svc.parseUnsubscribeToken("tenantA", ""), null);
  });
  it("ip hash is salted and never the raw ip", () => {
    const h = svc.hashIp("1.2.3.4");
    assert.ok(!h.includes("1.2.3.4") && h.length === 32);
  });
});

describe("subscribe (double opt-in)", () => {
  it("rejects missing consent, bad email, extra keys and a foreign origin", async () => {
    assert.equal((await pub("", A, subA, { email: email("x"), consent: false })).status, 400);
    assert.equal((await pub("", A, subA, { email: "not-an-email", consent: true })).status, 400);
    assert.equal((await pub("", A, subA, { email: email("x"), consent: true, admin: 1 })).status, 400);
    assert.equal((await pub("", A, subA, { email: email("x"), consent: true }, { origin: "https://evil.example" })).status, 403);
    assert.equal(await rowOf(A, email("x")), null);
  });
  it("honeypot answers success but stores and sends nothing", async () => {
    const before = sent.length;
    const r = await subscribe("A", email("bot"), { website: "http://spam" });
    assert.equal(r.status, 202);
    assert.equal(await rowOf(A, email("bot")), null);
    assert.equal(sent.length, before);
  });
  let rawToken = "";
  it("creates a pending row with consent proof, hashed token, and mails the confirm link", async () => {
    const before = sent.length;
    const ip = "203.0.113.9";
    const r = await subscribe("A", email("Happy").toUpperCase(), {}, { ip });
    assert.equal(r.status, 202);
    assert.equal(r.json.message, shared.GENERIC_SUBSCRIBE_MESSAGE);
    assert.equal(sent.length, before + 1);
    rawToken = rawTokenFrom(sent[sent.length - 1].html);
    const row = await rowOf(A, email("happy"));
    assert.ok(row, "email stored lower-cased");
    assert.equal(row.status, "pending");
    assert.match(row.consentText, /I agree to receive emails with offers and farming tips from .+ I can unsubscribe at any time./); // store name falls back to "this store" outside the Next runtime (unstable_cache)
    assert.ok(row.consentAt);
    assert.ok(row.ipHash && !row.ipHash.includes("203.0.113.9"));
    assert.notEqual(row.confirmTokenHash, rawToken, "token stored hashed");
    assert.equal(row.confirmTokenHash!.length, 64);
    assert.ok(row.confirmExpiresAt!.getTime() > Date.now() + 40 * 3600_000);
  });
  it("a second sign-up inside the cooldown sends nothing and answers identically", async () => {
    const before = sent.length;
    const r = await subscribe("A", email("happy"));
    assert.equal(r.status, 202);
    assert.equal(r.json.message, shared.GENERIC_SUBSCRIBE_MESSAGE);
    assert.equal(sent.length, before);
  });
  it("confirm: wrong token 400, right token succeeds once, reuse is invalid", async () => {
    assert.equal((await pub("/confirm", A, subA, { token: "0".repeat(64) })).status, 400);
    assert.equal((await pub("/confirm", B, subB, { token: rawToken })).status, 400, "another store cannot consume it");
    const ok = await pub("/confirm", A, subA, { token: rawToken });
    assert.equal(ok.status, 200);
    const row = await rowOf(A, email("happy"));
    assert.equal(row!.status, "confirmed");
    assert.equal(row!.confirmTokenHash, null, "single use: hash cleared");
    const again = await pub("/confirm", A, subA, { token: rawToken });
    assert.equal(again.status, 400);
    assert.ok(sent.some((m) => /unsubscribe/i.test(m.html) && m.to === email("happy")), "welcome mail carries an unsubscribe link");
  });
  it("an already confirmed address gets the same generic answer and no mail (no enumeration)", async () => {
    const before = sent.length;
    const r = await subscribe("A", email("happy"));
    assert.equal(r.status, 202);
    assert.equal(r.json.message, shared.GENERIC_SUBSCRIBE_MESSAGE);
    assert.equal(sent.length, before);
    assert.equal((await rowOf(A, email("happy")))!.status, "confirmed");
  });
  it("an expired token is reported as expired", async () => {
    await subscribe("A", email("late"));
    const raw = rawTokenFrom(sent[sent.length - 1].html);
    await withTenantContext(A, (tx) => tx.newsletterSubscriber.updateMany({ where: { tenantId: A, email: email("late") }, data: { confirmExpiresAt: new Date(Date.now() - 1000) } }));
    const r = await pub("/confirm", A, subA, { token: raw });
    assert.equal(r.status, 400);
    assert.equal(r.json.reason, "expired");
    assert.equal((await rowOf(A, email("late")))!.status, "pending");
  });
  it("per-email limit: the 4th request in an hour is silently accepted without mail", async () => {
    const e = email("flood");
    const before = sent.length;
    for (let i = 0; i < 4; i++) {
      const r = await subscribe("A", e);
      assert.equal(r.status, 202);
      if (i === 0) await withTenantContext(A, (tx) => tx.newsletterSubscriber.updateMany({ where: { tenantId: A, email: e }, data: { confirmSentAt: new Date(Date.now() - 120_000) } }));
      if (i === 1) await withTenantContext(A, (tx) => tx.newsletterSubscriber.updateMany({ where: { tenantId: A, email: e }, data: { confirmSentAt: new Date(Date.now() - 120_000) } }));
    }
    assert.ok(sent.length - before <= 3, "at most 3 mails for one address per hour");
  });
});

describe("unsubscribe", () => {
  it("valid token unsubscribes (idempotent); tampered and cross-tenant tokens fail", async () => {
    const row = (await rowOf(A, email("happy")))!;
    const token = svc.signUnsubscribeToken(A, row.id);
    assert.equal((await pub("/unsubscribe", A, subA, { token: token.slice(0, -2) + "00" })).status, 400);
    assert.equal((await pub("/unsubscribe", B, subB, { token })).status, 400, "token of store A is useless on store B");
    assert.equal((await pub("/unsubscribe", A, subA, { token })).status, 200);
    assert.equal((await rowOf(A, email("happy")))!.status, "unsubscribed");
    assert.equal((await pub("/unsubscribe", A, subA, { token })).status, 200, "idempotent");
  });
  it("an unsubscribed address can sign up again and goes back to pending (new double opt-in)", async () => {
    const e = email("again");
    await subscribe("A", e);
    const raw = rawTokenFrom(sent[sent.length - 1].html);
    assert.equal((await pub("/confirm", A, subA, { token: raw })).status, 200);
    const id = (await rowOf(A, e))!.id;
    assert.equal((await pub("/unsubscribe", A, subA, { token: svc.signUnsubscribeToken(A, id) })).status, 200);
    const before = sent.length;
    await subscribe("A", e);
    const again = (await rowOf(A, e))!;
    assert.equal(again.status, "pending");
    assert.equal(again.unsubscribedAt, null);
    assert.equal(sent.length, before + 1);
  });
});

describe("tenant isolation and RLS", () => {
  it("the same address is a separate subscriber per store", async () => {
    await subscribe("B", email("happy"));
    const a = await rowOf(A, email("happy"));
    const b = await rowOf(B, email("happy"));
    assert.ok(a && b && a.id !== b.id);
  });
  it("RLS: store B context cannot read or update store A rows even with the id", async () => {
    const a = (await rowOf(A, email("happy")))!;
    const seen = await withTenantContext(B, (tx) => tx.newsletterSubscriber.findMany({ where: { id: a.id } }));
    assert.equal(seen.length, 0);
    const upd = await withTenantContext(B, (tx) => tx.newsletterSubscriber.updateMany({ where: { id: a.id }, data: { status: "confirmed" } }));
    assert.equal(upd.count, 0);
  });
});

describe("dashboard API (list, export, delete)", () => {
  const route = () => import("../../app/api/dashboard/subscribers/route");
  const exportRoute = () => import("../../app/api/dashboard/subscribers/export/route");
  const idRoute = () => import("../../app/api/dashboard/subscribers/[id]/route");
  const asA = (roles: string[]) => actAs({ id: roles[0] === "tenant_owner" ? ownerA : `sf3n_u_${roles[0]}`, tenantId: A, roles });

  it("unauthenticated and wrong role are refused", async () => {
    actAs(null);
    assert.ok([401, 307].includes((await call(await route(), { tenantId: A, subdomain: subA })).status));
    asA(["order_manager"]);
    assert.equal((await call(await route(), { tenantId: A, subdomain: subA })).status, 403);
    asA(["content_manager"]);
    assert.equal((await call(await exportRoute(), { tenantId: A, subdomain: subA })).status, 403);
  });
  it("owner lists only this store with counts, never tokens or ip hash", async () => {
    asA(["tenant_owner"]);
    const r = await call(await route(), { tenantId: A, subdomain: subA, query: "status=all&page=1&pageSize=50" });
    assert.equal(r.status, 200);
    const subs = r.json.subscribers as Record<string, unknown>[];
    assert.ok(subs.length >= 3);
    for (const s of subs) {
      assert.ok(!("confirmTokenHash" in s) && !("ipHash" in s) && !("consentText" in s));
      assert.match(String(s.email), /sf3n-/);
    }
    const counts = r.json.counts as Record<string, number>;
    assert.ok(counts.pending >= 1);
    assert.equal((await call(await route(), { tenantId: A, subdomain: subA, query: "status=bogus" })).status, 400);
    const q = await call(await route(), { tenantId: A, subdomain: subA, query: `status=all&q=${encodeURIComponent("%")}` });
    assert.equal((q.json.subscribers as unknown[]).length, 0, "LIKE wildcards are literal");
  });
  it("store B's owner context sees none of store A's subscribers", async () => {
    actAs({ id: `sf3n_ownerb_${run}`, tenantId: B, roles: ["tenant_owner"] });
    await withTenantContext(B, (tx) => tx.user.create({ data: { id: `sf3n_ownerb_${run}`, tenantId: B, roles: ["tenant_owner"], name: "b", email: `b-${run}@example.test`, passwordHash: "x" } }));
    const r = await call(await route(), { tenantId: B, subdomain: subB, query: "status=all" });
    assert.equal(r.status, 200);
    const emails = (r.json.subscribers as { email: string }[]).map((s) => s.email);
    assert.deepEqual(emails, [email("happy")], "only B's own row");
  });
  it("export is CSV with BOM + header, honours the status filter, and writes an audit row", async () => {
    asA(["tenant_owner"]);
    const mod = await exportRoute();
    const req = new NextRequest(`http://${subA}.localhost:3000/api/x?status=all`, { headers: { "x-tenant-id": A, "x-tenant-subdomain": subA } });
    const res: Response = await mod.GET(req, { params: Promise.resolve({}) });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/csv/);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], "UTF-8 BOM");
    const text = buf.toString("utf8").replace(/^﻿/, "");
    assert.ok(text.startsWith("email,status,consentAt,confirmedAt,unsubscribedAt"));
    assert.ok(text.includes(email("happy")));
    const audit = await withTenantContext(A, (tx) => tx.auditLog.count({ where: { tenantId: A, action: "subscribers_exported" } }));
    assert.equal(audit, 1);
  });
  it("delete removes the row for good, 404s for another store's id, and audits without the address", async () => {
    asA(["tenant_owner"]);
    const mine = (await rowOf(A, email("late")))!;
    const bRow = (await rowOf(B, email("happy")))!;
    const mod = await idRoute();
    assert.equal((await call(mod, { method: "DELETE", tenantId: A, subdomain: subA, params: { id: bRow.id } })).status, 404);
    assert.ok(await rowOf(B, email("happy")), "foreign row untouched");
    assert.equal((await call(mod, { method: "DELETE", tenantId: A, subdomain: subA, params: { id: mine.id } })).status, 200);
    assert.equal(await rowOf(A, email("late")), null);
    const log = await withTenantContext(A, (tx) => tx.auditLog.findFirst({ where: { tenantId: A, action: "subscriber_deleted" } }));
    assert.ok(log);
    assert.ok(!JSON.stringify(log).includes("late"), "no address in the audit row");
    assert.equal((await call(mod, { method: "DELETE", tenantId: A, subdomain: subA, params: { id: mine.id }, origin: "https://evil.example" })).status, 403);
  });
});

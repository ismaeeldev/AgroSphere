/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: fake Stripe / session stubs / loosely typed route modules */
// audit-a: dashboard money routes driven for real (guards, CSRF, validation, RLS, SQL are genuine; only the session layer and Stripe are faked), THROWAWAY tenants (tag auda, purged).
// Role matrix + plan gates + cross-tenant ids + input handling + the refund route's money rules.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-routes-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { getStripe } = await import("../../lib/stripe/client");
const { inngest } = await import("../../lib/inngest/client");
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
await H.captureEmails();

// ---- fake Stripe for the refund route: a 20.00 charge, refunds recorded ----
const stripeState = { charge: 2000, refunded: 0 };
const refundCalls: { amount: number; key?: string; reverse_transfer?: boolean; refund_application_fee?: boolean }[] = [];
const s = getStripe() as any;
s.paymentIntents.retrieve = async (id: string) => ({ id, latest_charge: { id: "ch_a", amount: stripeState.charge, amount_refunded: stripeState.refunded } });
s.refunds.create = async (p: any, o: any) => { refundCalls.push({ amount: p.amount, key: o?.idempotencyKey, reverse_transfer: p.reverse_transfer, refund_application_fee: p.refund_application_fee }); return { id: `re_${refundCalls.length}`, status: "succeeded" }; };

const B = await H.seedTenant("business", [10, 19.99, 0.1], [50, 50, 50]);
const S = await H.seedTenant("startup", [10], [50]);
const X = await H.seedTenant("business", [10], [50]);
const mods: Record<string, any> = {
  orders: await import("../../app/api/dashboard/orders/route"),
  order: await import("../../app/api/dashboard/orders/[id]/route"),
  transition: await import("../../app/api/dashboard/orders/[id]/transition/route"),
  refund: await import("../../app/api/dashboard/orders/[id]/refund/route"),
  resolve: await import("../../app/api/dashboard/orders/[id]/resolve-oversold/route"),
  notes: await import("../../app/api/dashboard/orders/[id]/notes/route"),
  exp: await import("../../app/api/dashboard/orders/export/route"),
  lookup: await import("../../app/api/dashboard/orders/lookup/route"),
  returns: await import("../../app/api/dashboard/orders/returns/route"),
  invoices: await import("../../app/api/dashboard/invoices/route"),
  discounts: await import("../../app/api/dashboard/discounts/route"),
  discount: await import("../../app/api/dashboard/discounts/[id]/route"),
  bundles: await import("../../app/api/dashboard/bundles/route"),
  finance: await import("../../app/api/dashboard/finance/overview/route"),
  restock: await import("../../app/api/dashboard/products/[id]/restock/route"),
  pb: await import("../../app/api/dashboard/products/[id]/price-breaks/route"),
};
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", fin: "finance_manager", om: "order_manager", pm: "product_manager", cm: "content_manager" };
const as = <T,>(fx: typeof B, role: string, fn: () => Promise<T>) => isolated(async () => { actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]] } as any); return fn(); });
const go = (fx: typeof B, role: string, mod: string, method: string, o: { query?: string; body?: unknown; params?: Record<string, string> } = {}) =>
  as(fx, role, () => call(mods[mod], { method, tenantId: fx.T, subdomain: fx.sub, ...o }));

after(async () => {
  for (const f of [B, S, X]) await H.purgeAll(f.T);
  await prisma.$disconnect();
});

describe("role matrix (allowed AND denied) for the money routes", () => {
  it("every role x route behaves as SRS 3.1.1 says, no 5xx", async () => {
    const o = await H.mkOrder(B, B.c1, [[0, 1]]);
    const ORD = ["om", "owner", "admin"], ORDR = [...ORD, "fin"], REF = ["owner", "admin", "fin"], FIN = ["fin", "owner", "admin"], PM = ["pm", "owner", "admin"], BUN = ["owner", "admin", "pm"];
    type R = { name: string; mod: string; method: string; allowed: string[]; query?: string; body?: unknown; params?: Record<string, string> };
    const routes: R[] = [
      { name: "orders GET", mod: "orders", method: "GET", allowed: ORD },
      { name: "orders POST", mod: "orders", method: "POST", allowed: ORD, body: {} },
      { name: "order GET", mod: "order", method: "GET", allowed: ORDR, params: { id: o.id } },
      { name: "transition", mod: "transition", method: "POST", allowed: ORD, params: { id: o.id }, body: { toStatus: "bogus" } },
      { name: "refund", mod: "refund", method: "POST", allowed: REF, params: { id: o.id }, body: { mode: "bogus" } },
      { name: "resolve", mod: "resolve", method: "POST", allowed: ORD, params: { id: o.id }, body: { action: "bogus" } },
      { name: "notes", mod: "notes", method: "POST", allowed: ORD, params: { id: o.id }, body: { body: "" } },
      { name: "export", mod: "exp", method: "GET", allowed: ORD, query: "status=bogus" },
      { name: "lookup", mod: "lookup", method: "GET", allowed: ORD, query: "type=bogus" },
      { name: "returns", mod: "returns", method: "GET", allowed: ORDR }, // F-411: finance_manager may READ the returns queue (decisions stay with ORDER_ROLES)
      { name: "invoices", mod: "invoices", method: "GET", allowed: ORDR },
      { name: "discounts GET", mod: "discounts", method: "GET", allowed: ORD },
      { name: "discounts POST", mod: "discounts", method: "POST", allowed: ORD, body: {} },
      { name: "bundles GET", mod: "bundles", method: "GET", allowed: BUN },
      { name: "finance", mod: "finance", method: "GET", allowed: FIN },
      { name: "restock", mod: "restock", method: "PATCH", allowed: PM, params: { id: B.products[0].id }, body: { stock: "x" } },
      { name: "price-breaks", mod: "pb", method: "GET", allowed: PM, params: { id: B.products[0].id } },
    ];
    const bad: string[] = [];
    const q: (() => Promise<void>)[] = [];
    for (const r of routes) for (const role of ["owner", "admin", "fin", "om", "pm", "cm"]) {
      q.push(async () => {
        const res = await go(B, role, r.mod, r.method, { query: r.query, body: r.body, params: r.params });
        const denied = res.status === 401 || res.status === 403;
        if (res.status >= 500) bad.push(`${r.name}/${role}: ${res.status}`);
        else if (r.allowed.includes(role) === denied) bad.push(`${r.name}/${role}: ${r.allowed.includes(role) ? "allowed expected" : "denied expected"}, got ${res.status} ${res.json.error}`);
      });
    }
    await Promise.all(Array.from({ length: 6 }, async () => { for (;;) { const t = q.shift(); if (!t) return; await t(); } }));
    assert.deepEqual(bad, []);
  });
  it("plan gates: Startup is refused on discounts / bundles / price breaks; a finance_manager on Startup cannot refund; finance read stays open", async () => {
    const paid = await H.mkOrder(S, S.c1, [[0, 1]], { status: "payment_confirmed", pi: `pi_${S.sub}`, total: 10 });
    assert.equal((await go(S, "owner", "discounts", "GET")).json.error, "plan_upgrade_required");
    assert.equal((await go(S, "owner", "bundles", "GET")).json.error, "plan_upgrade_required");
    assert.equal((await go(S, "owner", "pb", "GET", { params: { id: S.products[0].id } })).json.error, "plan_upgrade_required");
    assert.equal((await go(S, "fin", "refund", "POST", { params: { id: paid.id }, body: { mode: "full", requestId: "abcdefgh1234" } })).json.error, "plan_upgrade_required");
    assert.equal((await go(S, "fin", "finance", "GET")).status, 200);
  });
  it("another tenant's order / discount / product ids are indistinguishable from nonexistent ones (404) and nothing changes", async () => {
    const oX = await H.mkOrder(X, X.c1, [[0, 1]], { status: "payment_confirmed", pi: `pi_${X.sub}`, total: 10, extra: { stockDecrementedAt: new Date() } });
    const dX = await withTenantContext(X.T, (tx) => tx.discount.create({ data: { tenantId: X.T, code: "XD", type: "percentage", value: 10 } }));
    const calls: [string, string, string, Record<string, string>, unknown][] = [
      ["order", "GET", "owner", { id: oX.id }, undefined], ["transition", "POST", "owner", { id: oX.id }, { toStatus: "cancelled" }], ["refund", "POST", "owner", { id: oX.id }, { mode: "full", requestId: "abcdefgh1234" }],
      ["resolve", "POST", "owner", { id: oX.id }, { action: "mark_resolved" }], ["notes", "POST", "owner", { id: oX.id }, { body: "x" }], ["discount", "PATCH", "owner", { id: dX.id }, { isActive: false }],
      ["discount", "DELETE", "owner", { id: dX.id }, undefined], ["restock", "PATCH", "owner", { id: X.products[0].id }, { stock: 9999 }], ["pb", "GET", "owner", { id: X.products[0].id }, undefined],
    ];
    const before = refundCalls.length;
    for (const [mod, method, role, params, body] of calls) {
      const r = await go(B, role, mod, method, { params, body });
      assert.equal(r.status, 404, `${mod} ${method} on a foreign id: ${r.status} ${JSON.stringify(r.json)}`);
    }
    assert.equal(refundCalls.length, before, "no refund was created for a foreign order");
    assert.equal((await withTenantContext(X.T, (tx) => tx.order.findUniqueOrThrow({ where: { id: oX.id } }))).status, "payment_confirmed");
    assert.equal((await withTenantContext(X.T, (tx) => tx.discount.findUniqueOrThrow({ where: { id: dX.id } }))).isActive, true);
    assert.equal(await H.stockOf(X, 0), 50);
  });
});

describe("refund route money rules", () => {
  async function paidOrder(extra: Record<string, unknown> = {}, total = 20) {
    stripeState.charge = Math.round(total * 100);
    stripeState.refunded = 0;
    return H.mkOrder(B, B.c1, [[0, 2]], { status: "payment_confirmed", pi: `pi_${B.sub}_${Math.random().toString(36).slice(2, 8)}`, total, extra: { stockDecrementedAt: new Date(), ...extra } });
  }
  // The route throttles 10 refund calls / 15 min per staff account: rotate through a pool of extra admins (<= 8 calls each).
  const pool: string[] = [];
  let poolUse = 0;
  const nextAdmin = async () => {
    if (pool.length === 0 || poolUse >= 8) {
      const id = `auda_adm_${Math.random().toString(36).slice(2, 9)}`;
      await withTenantContext(B.T, (tx) => tx.user.create({ data: { id, tenantId: B.T, roles: ["tenant_admin"], name: "pool admin", email: `${id}@audita.invalid`, passwordHash: "x" } }));
      pool.push(id);
      poolUse = 0;
    }
    poolUse++;
    return pool[pool.length - 1];
  };
  const refund = async (id: string, body: Record<string, unknown>, role: string | null = null) => {
    const payload = { requestId: "req-" + Math.random().toString(36).slice(2, 12), ...body };
    if (role) return go(B, role, "refund", "POST", { params: { id }, body: payload });
    const uid = await nextAdmin();
    return isolated(async () => { actAs({ id: uid, tenantId: B.T, roles: ["tenant_admin"] } as any); return call(mods.refund, { method: "POST", tenantId: B.T, subdomain: B.sub, params: { id }, body: payload }); });
  };

  it("partial refunds: exact minor units, reverse_transfer true and refund_application_fee false on EVERY call", async () => {
    const o = await paidOrder();
    const r = await refund(o.id, { mode: "partial", amount: 5.25 });
    assert.equal(r.status, 202);
    const c = refundCalls.at(-1)!;
    assert.equal(c.amount, 525);
    assert.equal(c.reverse_transfer, true);
    assert.equal(c.refund_application_fee, false);
  });
  it("A-009 amounts with more than 2 decimals are rejected instead of being rounded to a different cent", async () => {
    const o = await paidOrder();
    const n = refundCalls.length;
    for (const amount of [0.005, 10.999, 33.335, 1.0000001, 5.555]) {
      const r = await refund(o.id, { mode: "partial", amount });
      assert.equal(r.status, 400, `amount ${amount}: ${r.status} ${JSON.stringify(r.json)}`);
      assert.equal(r.json.error, "validation_error");
    }
    assert.equal(refundCalls.length, n, "no Stripe refund was attempted");
  });
  it("invalid amounts and modes are refused with a 400 and never reach Stripe: 0, negative, string, null, array, Infinity-like, huge", async () => {
    const o = await paidOrder();
    const n = refundCalls.length;
    for (const amount of [0, -5, "5", null, [5], { a: 1 }, 1e21, true]) {
      const r = await refund(o.id, { mode: "partial", amount });
      assert.ok(r.status === 400, `amount ${JSON.stringify(amount)} -> ${r.status}`);
    }
    for (const mode of ["", "FULL", null, 5, ["full"]]) assert.equal((await refund(o.id, { mode })).status, 400);
    assert.equal((await go(B, "owner", "refund", "POST", { params: { id: o.id }, body: { mode: "full" } })).status, 400, "missing requestId");
    assert.equal(refundCalls.length, n);
  });
  it("more than is left is refused (exceeds_refundable) and a full refund refunds exactly what is left", async () => {
    const o = await paidOrder({ refundedAmount: 12.5 }, 20);
    stripeState.refunded = 1250;
    const over = await refund(o.id, { mode: "partial", amount: 7.51 });
    assert.equal(over.status, 400);
    assert.equal(over.json.error, "exceeds_refundable");
    const full = await refund(o.id, { mode: "full" });
    assert.equal(full.status, 202);
    assert.equal(refundCalls.at(-1)!.amount, 750);
  });
  it("the same request token twice sends the SAME idempotency key (a double submit replays, never refunds twice)", async () => {
    const o = await paidOrder();
    const body = { mode: "partial", amount: 3, requestId: "token-aaaaaaaa" };
    await go(B, "fin", "refund", "POST", { params: { id: o.id }, body });
    await go(B, "fin", "refund", "POST", { params: { id: o.id }, body });
    const keys = refundCalls.slice(-2).map((c) => c.key);
    assert.equal(keys[0], keys[1]);
  });
  it("refund gates: order_manager 403, pending / payment_failed / no PaymentIntent / lost dispute are 409 and fully refunded is 409", async () => {
    const o = await paidOrder();
    assert.equal((await refund(o.id, { mode: "full" }, "om")).status, 403);
    const pend = await H.mkOrder(B, B.c1, [[0, 1]]);
    assert.equal((await refund(pend.id, { mode: "full" })).status, 409);
    const off = await H.mkOrder(B, B.c1, [[0, 1]], { status: "payment_confirmed", total: 10 });
    assert.equal((await refund(off.id, { mode: "full" })).json.error, "no_payment_intent");
    const lost = await paidOrder({ status: "disputed", disputeOutcome: "lost", disputeReason: "fraudulent", disputeAmount: 20 });
    assert.equal((await refund(lost.id, { mode: "full" })).json.error, "dispute_lost");
    const done = await paidOrder({ refundedAmount: 20 });
    assert.equal((await refund(done.id, { mode: "full" })).json.error, "already_fully_refunded");
  });
  it("20 concurrent refund submissions from one staff member: the per-staff throttle bounds them and nothing is a 5xx", async () => {
    const o = await paidOrder();
    const rs = await Promise.all(Array.from({ length: 14 }, (_, i) => go(B, "admin", "refund", "POST", { params: { id: o.id }, body: { mode: "partial", amount: 0.5, requestId: `conc-${i}-aaaaaaaa` } })));
    assert.ok(rs.every((r) => r.status < 500), JSON.stringify(rs.map((r) => r.status)));
    assert.ok(rs.some((r) => r.status === 429), "throttled after 10 per 15 minutes");
  });
});

describe("state machine through the API", () => {
  it("every illegal staff jump is a 409 invalid_transition; legal ones pass; replay is idempotent", async () => {
    const o = await H.mkOrder(B, B.c1, [[0, 1]], { status: "payment_confirmed", total: 10, extra: { stockDecrementedAt: new Date() } });
    for (const to of ["delivered", "shipped", "refunded", "disputed", "payment_confirmed_oversold", "payment_failed", "pending"]) {
      const r = await go(B, "om", "transition", "POST", { params: { id: o.id }, body: { toStatus: to } });
      assert.equal(r.status, 409, `${to}: ${r.status}`);
      assert.equal(r.json.error, "invalid_transition");
    }
    assert.equal((await go(B, "om", "transition", "POST", { params: { id: o.id }, body: { toStatus: "processing" } })).status, 200);
    const again = await go(B, "om", "transition", "POST", { params: { id: o.id }, body: { toStatus: "processing" } });
    assert.equal(again.status, 200);
    assert.equal(again.json.changed, false);
    for (const to of ["payment_confirmed", "pending", "delivered"]) assert.equal((await go(B, "om", "transition", "POST", { params: { id: o.id }, body: { toStatus: to } })).status, 409);
    assert.equal((await go(B, "om", "transition", "POST", { params: { id: o.id }, body: { toStatus: "shipped" } })).status, 200);
    assert.equal((await go(B, "om", "transition", "POST", { params: { id: o.id }, body: { toStatus: "cancelled" } })).status, 409, "no cancel after shipping");
    assert.equal((await go(B, "om", "transition", "POST", { params: { id: o.id }, body: { toStatus: "delivered" } })).status, 200);
    assert.equal((await go(B, "om", "transition", "POST", { params: { id: o.id }, body: { toStatus: "cancelled" } })).status, 409);
  });
  it("the oversold resolutions are only available on an oversold order and each is single-shot", async () => {
    const notOver = await H.mkOrder(B, B.c1, [[0, 1]], { status: "payment_confirmed", total: 10 });
    for (const action of ["mark_resolved", "cancel_no_refund", "refund_and_cancel"]) {
      const r = await go(B, "owner", "resolve", "POST", { params: { id: notOver.id }, body: { action, reason: "no payment taken here" } });
      assert.equal(r.status, 409, `${action}: ${r.status} ${JSON.stringify(r.json)}`);
    }
    const over = await H.mkOrder(B, B.c1, [[0, 1]], { status: "payment_confirmed_oversold", total: 10 });
    assert.equal((await go(B, "owner", "resolve", "POST", { params: { id: over.id }, body: { action: "cancel_no_refund" } })).status, 400, "a reason is required");
    assert.equal((await go(B, "owner", "resolve", "POST", { params: { id: over.id }, body: { action: "refund_and_cancel" } })).json.error, "no_payment_intent");
    assert.equal((await go(B, "owner", "resolve", "POST", { params: { id: over.id }, body: { action: "cancel_no_refund", reason: "paid by bank transfer, refunded by hand" } })).status, 200);
    assert.equal((await go(B, "owner", "resolve", "POST", { params: { id: over.id }, body: { action: "cancel_no_refund", reason: "again" } })).status, 409);
    assert.equal((await H.orderRow(B, over.id)).status, "cancelled");
  });
});

describe("export / list input handling and CSV content", () => {
  it("the CSV export contains the customer text neutralised against formula injection, and unpaid orders carry no fee", async () => {
    await withTenantContext(B.T, (tx) => tx.user.update({ where: { id: B.c2 }, data: { name: "=HYPERLINK(\"http://evil.invalid\",\"x\")" } }));
    await H.mkOrder(B, B.c2, [[0, 1]], { status: "pending", total: 10, fee: 0.5 });
    const { NextRequest } = await import("next/server");
    void NextRequest;
    const res = await isolated(async () => { actAs({ id: B.owner, tenantId: B.T, roles: ["tenant_owner"] } as any); return mods.exp.GET(new (await import("next/server")).NextRequest(`http://${B.sub}.localhost:3000/api/x?view=all`, { headers: { "x-tenant-id": B.T, "x-tenant-subdomain": B.sub } }), { params: Promise.resolve({}) }); });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /'=HYPERLINK/);
    assert.ok(!/(^|,)"?=HYPERLINK/m.test(text.replace(/'=HYPERLINK/g, "")), "no cell starts with =");
    const pending = text.split("\r\n").find((l) => l.includes("pending") && l.includes("evil"));
    assert.ok(pending, "pending row present");
    assert.match(pending!, /,0\.00,0\.00,pending/, "stripe_fee and net_amount are 0.00 for the unpaid order");
  });
  it("hostile query strings never produce a 5xx", async () => {
    const qs = ["page=-1", "page=1e9", "pageSize=100000", "sort=__proto__&dir=sideways", "status=a&status=b", "view=all&view=oversold", "q=" + "a".repeat(5000), "q=%E0%A4%A", "from=2026-02-30", "to=9999-99-99", "from=2026-12-31&to=2026-01-01", "q=%25_%5C", "range=ytd&range=7d", "range=" + "x".repeat(2000)];
    const bad: string[] = [];
    await Promise.all(qs.flatMap((q) => ["orders", "exp", "invoices", "returns", "finance", "discounts", "bundles"].map(async (m) => {
      const r = await go(B, "owner", m, "GET", { query: q });
      if (r.status >= 500) bad.push(`${m}?${q.slice(0, 40)} -> ${r.status}`);
    })));
    assert.deepEqual(bad, []);
  });
});

describe("order notes: author-or-admin rules and ids", () => {
  it("only the author or an owner/admin may edit or delete; a note id under the wrong order is 404; limits and plain-text storage", async () => {
    const notesItem = await import("../../app/api/dashboard/orders/[id]/notes/[noteId]/route");
    const om2 = `auda_om2_${Math.random().toString(36).slice(2, 8)}`;
    await withTenantContext(B.T, (tx) => tx.user.create({ data: { id: om2, tenantId: B.T, roles: ["order_manager"], name: "om two", email: `${om2}@audita.invalid`, passwordHash: "x" } }));
    const o1 = await H.mkOrder(B, B.c1, [[0, 1]]);
    const o2 = await H.mkOrder(B, B.c1, [[0, 1]]);
    const created = await go(B, "om", "notes", "POST", { params: { id: o1.id }, body: { body: "<script>alert(1)</script> first" } });
    assert.equal(created.status, 201);
    assert.equal(created.json.note.body, "<script>alert(1)</script> first", "stored as plain text, never interpreted");
    const nid = created.json.note.id as string;
    const asOm2 = (method: string, params: Record<string, string>, body?: unknown) => isolated(async () => { actAs({ id: om2, tenantId: B.T, roles: ["order_manager"] } as never); return call(notesItem, { method, tenantId: B.T, subdomain: B.sub, params, body }); });
    assert.equal((await asOm2("PATCH", { id: o1.id, noteId: nid }, { body: "hijack" })).status, 403);
    assert.equal((await asOm2("DELETE", { id: o1.id, noteId: nid })).status, 403);
    assert.equal((await as(B, "om", () => call(notesItem, { method: "PATCH", tenantId: B.T, subdomain: B.sub, params: { id: o2.id, noteId: nid }, body: { body: "x" } }))).status, 404, "note under another order's url");
    assert.equal((await as(B, "admin", () => call(notesItem, { method: "PATCH", tenantId: B.T, subdomain: B.sub, params: { id: o1.id, noteId: nid }, body: { body: "edited by admin" } }))).status, 200);
    assert.equal((await go(B, "om", "notes", "POST", { params: { id: o1.id }, body: { body: "x".repeat(2001) } })).status, 400);
    assert.equal((await go(B, "om", "notes", "POST", { params: { id: o1.id }, body: { body: "   " } })).status, 400);
    assert.equal((await go(B, "om", "notes", "POST", { params: { id: o1.id }, body: { body: "a\u0000b" } })).status, 400, "NUL is a 400, not a 500");
    assert.equal((await as(B, "owner", () => call(notesItem, { method: "DELETE", tenantId: B.T, subdomain: B.sub, params: { id: o1.id, noteId: nid } }))).status, 200);
  });
});

describe("orders list pagination: every order exactly once across pages, oversold pinned first, for every sort", () => {
  it("33 orders (3 oversold) paged by 10 under each sort/dir; a page past the end is empty; pageSize is capped", async () => {
    const P = await H.seedTenant("business", [10], [100]);
    try {
      const statuses = ["payment_confirmed", "processing", "shipped", "delivered", "cancelled", "pending", "refunded"] as const;
      await withTenantContext(P.T, async (tx) => {
        const data = Array.from({ length: 33 }, (_, i) => ({
          tenantId: P.T, customerId: i % 2 ? P.c1 : P.c2, status: (i < 3 ? "payment_confirmed_oversold" : statuses[i % statuses.length]) as never, subtotal: 10 + (i % 7), tax: 0, total: 10 + (i % 7),
          currency: "USD", applicationFeeAmount: 0, shippingAddress: H.ADDR, createdAt: new Date(Date.now() - i * 3600e3),
        }));
        await tx.order.createMany({ data });
      });
      const listAs = (q: string) => as(P, "owner", () => call(mods.orders, { method: "GET", tenantId: P.T, subdomain: P.sub, query: q }));
      for (const sort of ["createdAt", "total", "customerName", "status"]) {
        for (const dir of ["asc", "desc"]) {
          const seen: string[] = [];
          let oversoldAfterNormal = false;
          let sawNormal = false;
          let pageCount = 1;
          for (let page = 1; page <= pageCount; page++) {
            const r = await listAs(`view=all&page=${page}&pageSize=10&sort=${sort}&dir=${dir}`);
            assert.equal(r.status, 200, `${sort}/${dir}/p${page}`);
            const rows = r.json.orders as { id: string; status: string }[];
            for (const o of rows) {
              if (o.status === "payment_confirmed_oversold") { if (sawNormal) oversoldAfterNormal = true; } else sawNormal = true;
              seen.push(o.id);
            }
            if (page === 1) { assert.equal(r.json.total, 33); pageCount = r.json.pageCount as number; assert.equal(pageCount, 4); }
            assert.equal(r.json.page, page);
          }
          assert.equal(seen.length, 33, `${sort}/${dir}: ${seen.length} rows`);
          assert.equal(new Set(seen).size, 33, `${sort}/${dir}: no duplicates`);
          assert.equal(oversoldAfterNormal, false, `${sort}/${dir}: oversold stays pinned to the top`);
        }
      }
      const past = await listAs("view=all&page=99&pageSize=10");
      assert.equal(past.status, 200);
      const big = await listAs("view=all&page=1&pageSize=100000");
      assert.ok(big.status === 200 && (big.json.orders as unknown[]).length <= 100, "pageSize is capped");
    } finally {
      await H.purgeAll(P.T);
    }
  });
});

describe("stock adjustments under concurrency (restock route)", () => {
  it("6 simultaneous +1 deltas land exactly +6; two writers holding the same expectedStock: exactly one wins, the other gets 409 stock_changed; bounds are enforced", async () => {
    const pid = B.products[2].id;
    await withTenantContext(B.T, (tx) => tx.product.update({ where: { id: pid }, data: { stock: 5 } }));
    const patch = (body: unknown) => go(B, "pm", "restock", "PATCH", { params: { id: pid }, body });
    const rs = await Promise.all(Array.from({ length: 6 }, () => patch({ delta: 1 })));
    assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.map((r) => r.status)));
    assert.equal(await H.stockOf(B, 2), 11);
    const [a, b] = await Promise.all([patch({ stock: 50, expectedStock: 11 }), patch({ stock: 70, expectedStock: 11 })]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.ok([50, 70].includes(await H.stockOf(B, 2)));
    for (const body of [{ stock: -1 }, { stock: 1.5 }, { delta: 0 }, { delta: -3 }, { stock: 2 ** 31 }, { delta: 2 ** 31 - 1 }]) {
      const r = await patch(body);
      assert.equal(r.status, 400, JSON.stringify(body) + " -> " + r.status);
    }
    const cur = await H.stockOf(B, 2);
    assert.ok(cur === 50 || cur === 70, "no rejected request changed the stock");
  });
});

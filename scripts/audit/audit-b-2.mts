// Audit B phase 2: webhook scenarios against prod build (signed with the test whsec from .env.local). Throwaway tenant cmrc3 only.
import Stripe from "stripe";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { check } = await import("./audit-b-lib.mts");
const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "cmrc3", isDemo: true }, select: { id: true } });
const W = <T,>(f: (tx: any) => Promise<T>) => withTenantContext(t.id, f);
const SECRET = process.env.STRIPE_WEBHOOK_SECRET!;
const ACCT = "acct_audit_b_fake";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const send = async (evt: object, sig?: string | null, rawOverride?: string) => {
  const payload = rawOverride ?? JSON.stringify(evt);
  const header = sig === undefined ? stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET }) : sig;
  const h: Record<string, string> = { "content-type": "application/json" };
  if (header !== null) h["stripe-signature"] = header;
  let r: Response; try { r = await fetch("http://localhost:3300/api/webhooks/stripe", { method: "POST", headers: h, body: payload }); } catch { r = await fetch("http://localhost:3300/api/webhooks/stripe", { method: "POST", headers: h, body: payload }); }
  return { status: r.status, body: await r.text() };
};
const { routeStripeWebhookEvent } = await import("../../lib/stripe/webhook-router");
const proc = async (evt: any) => { try { await routeStripeWebhookEvent(evt as any); return { status: 200, body: "ok" }; } catch (e) { return { status: 500, body: String(e).slice(0, 200) }; } };
let n = 0;
const evId = () => `evt_auditb_${Date.now()}_${n++}`;
const completed = (orderId: string, sessionId: string, amountMinor: number, extra: any = {}) => ({
  id: evId(), object: "event", api_version: "2024-06-20", created: Math.floor(Date.now() / 1000), livemode: false, type: "checkout.session.completed", account: ACCT, pending_webhooks: 1, request: { id: null, idempotency_key: null },
  data: { object: { id: sessionId, object: "checkout.session", client_reference_id: orderId, payment_status: "paid", status: "complete", payment_intent: extra.pi ?? `pi_auditb_${sessionId}`, amount_total: amountMinor, amount_subtotal: amountMinor, currency: "usd", total_details: { amount_tax: 0, amount_discount: 0 }, metadata: { orderId } } },
});
const cust = await W((tx) => tx.user.findFirstOrThrow({ where: { tenantId: t.id, email: "auditb1@example.test" }, select: { id: true } }));
const cat = await W((tx) => tx.category.findFirstOrThrow({ where: { tenantId: t.id }, select: { id: true } }));
async function mkProduct(name: string, stock: number, price = 10) {
  return W((tx) => tx.product.create({ data: { tenantId: t.id, categoryId: cat.id, name, description: "audit b", price, stock, currency: "USD" }, select: { id: true } }));
}
async function mkOrder(productId: string, qty: number, price = 10, tag = "") {
  const total = price * qty;
  return W((tx) => tx.order.create({ data: { tenantId: t.id, customerId: cust.id, status: "pending", subtotal: total, tax: 0, total, currency: "USD", applicationFeeAmount: 0, shippingAddress: { fullName: "A", phone: "1", line1: "x", city: "c", country: "Kenya" }, stripeCheckoutSessionId: `cs_auditb_${Date.now()}_${n++}${tag}`, items: { create: [{ productId, name: "audit item", price, quantity: qty }] } }, select: { id: true, stripeCheckoutSessionId: true } }));
}
async function status(id: string) { return W((tx) => tx.order.findUnique({ where: { id }, select: { status: true, stockDecrementedAt: true, stripePaymentIntentId: true, total: true } })); }
async function waitStatus(id: string, notIn = ["pending"], ms = 90000) { const t0 = Date.now(); for (;;) { const s = await status(id); if (!notIn.includes(s!.status) || Date.now() - t0 > ms) return s!; await sleep(2000); } }
const stock = async (id: string) => (await W((tx) => tx.product.findUnique({ where: { id }, select: { stock: true } })))!.stock;

// --- W1 happy path + dup
const p1 = await mkProduct("AUDITB happy", 5);
const o1 = await mkOrder(p1.id, 2);
const e1 = completed(o1.id, o1.stripeCheckoutSessionId!, 2000);
let r = await proc(e1);
check("J-220/handler ran", r.status === 200, r.body);
const s1 = await waitStatus(o1.id);
check("J-220/order -> payment_confirmed via webhook (no browser)", s1.status === "payment_confirmed", JSON.stringify(s1));
check("J-216/stock decremented 5->3 once", (await stock(p1.id)) === 3 && !!s1.stockDecrementedAt, String(await stock(p1.id)));
const stock0 = await stock(p1.id);
r = await proc(e1);
check("J-280/duplicate event id -> duplicate", stock0 === (await stock(p1.id)), "handler re-run is no-op");
r = await proc(completed(o1.id, o1.stripeCheckoutSessionId!, 2000, { pi: s1.stripePaymentIntentId }));
await sleep(500);
check("J-220/same session new event id: no second decrement", (await stock(p1.id)) === 3, String(await stock(p1.id)));

// --- amount mismatch
const p2 = await mkProduct("AUDITB mismatch", 5);
const o2 = await mkOrder(p2.id, 1);
await proc(completed(o2.id, o2.stripeCheckoutSessionId!, 500));
await sleep(500);
const s2 = await status(o2.id);
check("J-220/amount mismatch parked pending, no stock move", s2!.status === "pending" && (await stock(p2.id)) === 5, JSON.stringify(s2));
const al = await prisma.auditLog.count({ where: { action: "stripe_webhook_amount_mismatch", targetId: o2.id } });
check("J-220/amount mismatch alert row", al >= 1, String(al));

// --- last-unit race, 20 concurrent
const p3 = await mkProduct("AUDITB race", 1);
const orders = [];
for (let i = 0; i < 20; i++) orders.push(await mkOrder(p3.id, 1, 10, "r" + i));
await Promise.all(orders.map((o) => proc(completed(o.id, o.stripeCheckoutSessionId!, 1000))));
await sleep(2000);
let sts: string[] = [];
for (let tries = 0; tries < 20; tries++) { sts = []; for (const o of orders) sts.push((await status(o.id))!.status); if (!sts.includes("pending")) break; await sleep(5000); }
const cnt = (x: string) => sts.filter((s) => s === x).length;
check("J-221/last unit: exactly 1 confirmed", cnt("payment_confirmed") === 1, JSON.stringify(sts.reduce((a: any, s) => ((a[s] = (a[s] ?? 0) + 1), a), {})));
check("J-221/19 oversold", cnt("payment_confirmed_oversold") === 19);
check("J-221/stock exactly 0 (never negative)", (await stock(p3.id)) === 0, String(await stock(p3.id)));

// --- late payment on cancelled order
const p4 = await mkProduct("AUDITB late", 5);
const o4 = await mkOrder(p4.id, 1);
await W((tx) => tx.order.update({ where: { id: o4.id }, data: { status: "cancelled" } }));
await proc(completed(o4.id, o4.stripeCheckoutSessionId!, 1000));
await sleep(500);
const al4 = await prisma.auditLog.findMany({ where: { targetId: o4.id }, select: { action: true } });
console.log("late payment audit rows", JSON.stringify(al4), "stock", await stock(p4.id));
check("J-220/late payment: stock untouched", (await stock(p4.id)) === 5);
await prisma.$disconnect();

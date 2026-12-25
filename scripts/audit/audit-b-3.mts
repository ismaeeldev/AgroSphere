// Audit B phase 3: retry the race orders left pending by DB-latency timeouts (simulates Inngest retry), then inspect oversold bookkeeping.
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { routeStripeWebhookEvent } = await import("../../lib/stripe/webhook-router");
const { check } = await import("./audit-b-lib.mts");
const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "cmrc3", isDemo: true }, select: { id: true } });
const W = async <T,>(f: (tx: any) => Promise<T>): Promise<T> => { for (let i = 0; ; i++) { try { return await withTenantContext(t.id, f); } catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 3000)); } } };
const prod = await W((tx) => tx.product.findFirstOrThrow({ where: { name: "AUDITB race" }, select: { id: true, stock: true } }));
const orders = await W((tx) => tx.order.findMany({ where: { items: { some: { productId: prod.id } } }, select: { id: true, status: true, stripeCheckoutSessionId: true, stockDecrementedAt: true } }));
console.log("before", JSON.stringify(orders.reduce((a: any, o: any) => ((a[o.status] = (a[o.status] ?? 0) + 1), a), {})));
let k = 0;
for (const o of orders.filter((o: any) => o.status === "pending")) {
  const evt: any = { id: `evt_auditb_retry_${Date.now()}_${k++}`, object: "event", type: "checkout.session.completed", account: "acct_audit_b_fake", livemode: false, data: { object: { id: o.stripeCheckoutSessionId, client_reference_id: o.id, payment_status: "paid", payment_intent: `pi_auditb_${o.stripeCheckoutSessionId}`, amount_total: 1000, currency: "usd", total_details: { amount_tax: 0 } } } };
  try { await routeStripeWebhookEvent(evt); } catch (e) { console.log("handler threw", String(e).slice(0, 120)); }
}
const after = await W((tx) => tx.order.findMany({ where: { items: { some: { productId: prod.id } } }, select: { status: true, stockDecrementedAt: true } }));
const c = after.reduce((a: any, o: any) => ((a[o.status] = (a[o.status] ?? 0) + 1), a), {});
console.log("after", JSON.stringify(c));
check("J-221/exactly 1 confirmed", c.payment_confirmed === 1);
check("J-221/19 oversold, none with stockDecrementedAt", c.payment_confirmed_oversold === 19 && after.filter((o: any) => o.status === "payment_confirmed_oversold" && o.stockDecrementedAt).length === 0, JSON.stringify(c));
const p = await W((tx) => tx.product.findUnique({ where: { id: prod.id }, select: { stock: true } }));
check("J-221/stock 0", p.stock === 0, String(p.stock));
await prisma.$disconnect();

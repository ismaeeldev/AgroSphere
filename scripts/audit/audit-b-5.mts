// Audit B phase 5: non-Stripe storefront journeys over real HTTP against :3300. Throwaway tenant cmrc3 only.
// npx tsx --env-file=.env.local scripts/audit/audit-b-5.mts
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { Client, ADDR, idem, check } = await import("./audit-b-lib.mts");
const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "cmrc3", isDemo: true }, select: { id: true } });
const W = async <T,>(f: (tx: any) => Promise<T>): Promise<T> => { for (let i = 0; ; i++) { try { return await withTenantContext(t.id, f); } catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 3000)); } } };
const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { check(name + " (script error)", false, String(e).slice(0, 200)); } };
await prisma.tenant.update({ where: { id: t.id }, data: { stripeConnectAccountId: "acct_audit_b_fake", stripeOnboardingComplete: true, minimumOrderAmount: 0, returnWindowDays: 14, returnsPolicy: "Returns accepted within the window." } });
const base = await W((tx) => tx.user.findFirstOrThrow({ where: { tenantId: t.id, email: "farmer@agrosphere.com" }, select: { passwordHash: true } }));
async function mkUser(n: string, verified = true) {
  const email = `auditb${n}@example.test`;
  return (await W((tx) => tx.user.findFirst({ where: { tenantId: t.id, email }, select: { id: true, email: true } }))) ?? (await W((tx) => tx.user.create({ data: { tenantId: t.id, roles: ["customer"], name: "Audit " + n, email, passwordHash: base.passwordHash, emailVerified: verified ? new Date() : null }, select: { id: true, email: true } })));
}
const cat = await W((tx) => tx.category.findFirstOrThrow({ where: { tenantId: t.id }, select: { id: true } }));
const prod = await W((tx) => tx.product.findFirstOrThrow({ where: { tenantId: t.id, isActive: true, requiresApplicatorCredential: false, stock: { gte: 20 } }, select: { id: true, price: true, name: true } }));
const price = Number(prod.price);
const u1 = await mkUser("1");
const u2 = await mkUser("2");
const c1 = new Client("cmrc3");
check("login u1", (await c1.login(u1.email, "AgroDemo2026!")) === 200);
async function setCart(userId: string, qty: number) {
  await W(async (tx) => {
    let cart = await tx.cart.findFirst({ where: { tenantId: t.id, customerId: userId } });
    if (!cart) cart = await tx.cart.create({ data: { tenantId: t.id, customerId: userId } });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cartItem.create({ data: { cartId: cart.id, productId: prod.id, quantity: qty } });
  });
}
await setCart(u1.id, 2);
const subtotal = price * 2;

// ---- coupons (J-214)
const mk = (code: string, o: any) => W((tx) => tx.discount.create({ data: { tenantId: t.id, code, type: "percentage", value: 10, usageLimitPerCustomer: null, ...o } }));
await mk("PCT10", {});
await mk("FIX5", { type: "fixed", value: 5 });
await mk("FIXHUGE", { type: "fixed", value: 100000 });
await mk("EXPIRED", { expiryDate: new Date(Date.now() - 86400000) });
await mk("FUTURE", { startDate: new Date(Date.now() + 86400000) });
await mk("INACTIVE", { isActive: false });
await mk("MIN5000", { minimumOrderValue: 5000 });
await mk("GLOBAL1", { usageLimitGlobal: 1, redemptionsUsed: 1 });
await mk("OTHERPROD", { scope: "products", scopeIds: ["nonexistent"] });
const val = async (code: string) => (await c1.req("POST", "/api/storefront/checkout/validate-discount", { code })).json;
await step("coupons", async () => {
  let r = await val("PCT10"); console.log("PCT10", JSON.stringify(r));
  check("J-214/percent 10% amountOff = 10% of subtotal", r?.valid === true && Math.abs(Number(r.amountOff) - subtotal * 0.1) < 0.011, JSON.stringify(r).slice(0, 200));
  r = await val("pct10"); check("J-214/case-insensitive", r?.valid === true);
  r = await val("FIX5"); check("J-214/fixed 5 off", r?.valid === true && Number(r.amountOff) === 5, JSON.stringify(r).slice(0, 160));
  r = await val("FIXHUGE"); check("J-214/fixed > subtotal capped at subtotal", r?.valid === true && Math.abs(Number(r.amountOff) - subtotal) < 0.011, JSON.stringify(r).slice(0, 160));
  for (const [code, reason] of [["EXPIRED", "expired"], ["FUTURE", "not_started"], ["INACTIVE", "inactive"], ["MIN5000", "minimum"], ["GLOBAL1", "usage"], ["OTHERPROD", "scope"]] as const) {
    r = await val(code); check(`J-214/${code} rejected`, r?.valid === false, JSON.stringify(r).slice(0, 140));
  }
});

// ---- price change in cart (J-213 / SD-318)
await step("price change", async () => {
  const before = (await c1.req("GET", "/cart")).text;
  await W((tx) => tx.product.update({ where: { id: prod.id }, data: { price: price + 7 } }));
  const after = (await c1.req("GET", "/cart")).text;
  const newShown = after.includes((price * 2 + 14).toFixed(2));
  const notice = /price (has )?changed|updated price|price update/i.test(after);
  check("J-213/cart shows new price (SD-318: silent, no notice)", newShown && !notice, `newShown=${newShown} notice=${notice}`);
  await W((tx) => tx.product.update({ where: { id: prod.id }, data: { price } }));
  void before;
});

// ---- orders in several statuses
const mkOrder = (userId: string, status: string, extra: any = {}) => W((tx) => tx.order.create({ data: { tenantId: t.id, customerId: userId, status, subtotal: 40, tax: 0, total: 40, currency: "USD", applicationFeeAmount: 0, shippingAddress: { fullName: "Audit", phone: "1", line1: "x", city: "c", country: "Kenya" }, stripePaymentIntentId: extra.pi, items: { create: [{ productId: prod.id, name: prod.name, price: 40, quantity: 1 }] } }, select: { id: true } }));
const oPend = await mkOrder(u1.id, "pending");
const oOver = await mkOrder(u1.id, "payment_confirmed_oversold");
const oShip = await mkOrder(u1.id, "shipped");
const oDel = await mkOrder(u1.id, "delivered");
const oPaid = await mkOrder(u1.id, "payment_confirmed", { pi: "pi_audit_nonexistent" });
const oOther = await mkOrder(u2.id, "delivered");
const post = (path: string, body?: unknown) => c1.req("POST", path, body ?? {});
await step("cancel", async () => {
  let r = await post(`/api/storefront/profile/orders/${oOver.id}/cancel`);
  console.log("cancel oversold:", r.status, r.text.slice(0, 220));
  check("J-232/SD-311 oversold cancel message is not 'already begun processing'", !/already begun processing/.test(r.text), r.json?.message ?? "");
  r = await post(`/api/storefront/profile/orders/${oDel.id}/cancel`);
  check("J-232/delivered cancel refused with accurate message", r.json?.success === false && !/begun processing/.test(r.text), r.json?.message ?? "(pre-fix build: message shows old text)");
  r = await post(`/api/storefront/profile/orders/${oOther.id}/cancel`);
  check("J-232/foreign order cancel 404", r.status === 404, String(r.status));
  r = await post(`/api/storefront/profile/orders/${oPend.id}/cancel`);
  check("J-232/pending cancel ok", r.json?.success === true && r.json?.status === "cancelled", r.text.slice(0, 160));
  r = await post(`/api/storefront/profile/orders/${oPend.id}/cancel`);
  check("J-232/double cancel -> already_cancelled", r.json?.error === "already_cancelled", r.text.slice(0, 160));
  r = await post(`/api/storefront/profile/orders/${oPaid.id}/cancel`);
  console.log("cancel paid (fake PI, refund must fail):", r.status, r.text.slice(0, 260));
  const st = await W((tx) => tx.order.findUnique({ where: { id: oPaid.id }, select: { status: true, stockRestoredAt: true } }));
  check("J-232/refund failure reverts order to payment_confirmed (never cancelled w/o refund)", st.status === "payment_confirmed", JSON.stringify(st));
});
await step("returns", async () => {
  let r = await post(`/api/storefront/profile/orders/${oShip.id}/return`, { reason: "damaged", note: "<b>broken</b>" });
  check("J-233/return on shipped 201", r.status === 201, r.text.slice(0, 160));
  r = await post(`/api/storefront/profile/orders/${oShip.id}/return`, { reason: "damaged" });
  check("J-233/second open request 409", r.status === 409, String(r.status));
  r = await post(`/api/storefront/profile/orders/${oPaid.id}/return`, { reason: "damaged" });
  check("J-233/return on payment_confirmed refused", r.status === 409, String(r.status));
  r = await post(`/api/storefront/profile/orders/${oDel.id}/return`, { reason: "other" });
  check("J-233/reason other without note 400", r.status === 400, String(r.status));
  r = await post(`/api/storefront/profile/orders/${oOther.id}/return`, { reason: "damaged" });
  check("J-233/foreign order 404", r.status === 404, String(r.status));
});
await step("tracking", async () => {
  let r = await c1.req("GET", `/profile/orders/${oShip.id}`);
  check("J-231/own order page 200", r.status === 200 && /shipped/i.test(r.text), String(r.status));
  check("J-231/SD-319 no tracking number concept", !/tracking number|carrier/i.test(r.text));
  r = await c1.req("GET", `/profile/orders/${oOther.id}`);
  check("J-231/foreign order page not served", r.status === 404 || r.status === 307 || /not found/i.test(r.text.slice(0, 20000)), String(r.status));
});
await step("reorder", async () => {
  await W((tx) => tx.product.update({ where: { id: prod.id }, data: { price: price + 3 } }));
  const r = await post(`/api/storefront/profile/orders/${oDel.id}/reorder`);
  console.log("reorder", r.status, r.text.slice(0, 200));
  check("J-236/reorder responds 2xx", r.status < 300);
  r.status; await W((tx) => tx.product.update({ where: { id: prod.id }, data: { price } }));
  const f = await post(`/api/storefront/profile/orders/${oOther.id}/reorder`);
  check("J-236/foreign order reorder 404", f.status === 404, String(f.status));
});
await step("addresses+export", async () => {
  let r = await post("/api/storefront/profile/addresses", { ...ADDR, label: "Home", isDefault: true });
  check("J-243/create address", r.status < 300, r.text.slice(0, 160));
  r = await post("/api/storefront/profile/addresses", { ...ADDR, line1: "x".repeat(500) });
  check("J-243/overlong rejected", r.status === 400, String(r.status));
  r = await c1.req("DELETE", "/api/storefront/profile/addresses/not-mine");
  check("J-243/foreign address delete 404", r.status === 404, String(r.status));
  r = await c1.req("GET", "/api/storefront/profile/export");
  check("J-244/export 200 own data only", r.status === 200 && !r.text.includes(u2.email), `${r.status} len ${r.text.length}`);
});
await step("newsletter+contact", async () => {
  let r = await c1.req("POST", "/api/storefront/newsletter", { email: "news-audit@example.test", consent: true });
  check("J-250/subscribe 202", r.status === 202, r.text.slice(0, 120));
  r = await c1.req("POST", "/api/storefront/newsletter", { email: "news-audit@example.test", consent: false });
  check("J-250/no consent 400", r.status === 400);
  r = await c1.req("GET", "/api/storefront/newsletter/unsubscribe?token=bogus");
  check("J-250/bogus unsubscribe token not 500", r.status < 500, String(r.status));
  r = await c1.req("POST", "/api/storefront/contact-messages", { name: "<script>alert(1)</script>", email: "c@example.test", message: "<img src=x onerror=alert(1)> hello long enough message" });
  check("J-251/contact 201", r.status === 201, r.text.slice(0, 140));
});
await step("robots/noindex", async () => {
  const rb = await c1.req("GET", "/robots.txt");
  console.log("robots:", rb.text.replace(/\n/g, " | ").slice(0, 300));
  for (const p of ["/checkout", "/checkout/success?orderId=x", "/profile", "/cart", "/login"]) {
    const r = await c1.req("GET", p);
    const noindex = /noindex/i.test(r.text.slice(0, 60000)) || /noindex/i.test(r.headers.get("x-robots-tag") ?? "");
    check(`J-289/${p} noindex`, noindex || /Disallow: \/(checkout|profile|cart)/i.test(rb.text), `status ${r.status}`);
  }
});
await step("unverified order", async () => {
  const u3 = await mkUser("3", false);
  const c3 = new Client("cmrc3");
  const st = await c3.login(u3.email, "AgroDemo2026!");
  await setCart(u3.id, 1);
  const r = await c3.req("POST", "/api/storefront/checkout/create-session", { shippingAddress: ADDR }, { "idempotency-key": idem() });
  console.log("unverified login", st, "checkout", r.status, r.text.slice(0, 120));
  check("SD-316/unverified account can start checkout (confirmed, known deviation)", st === 200 && r.status !== 403, `${st}/${r.status}`);
});
await prisma.$disconnect();

// Audit B phase 1: checkout gates over real HTTP. npx tsx --env-file=.env.local scripts/audit/audit-b-1.mts
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { Client, ADDR, idem, check } = await import("./audit-b-lib.mts");
const SUB = "cmrc3";
const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: SUB, isDemo: true }, select: { id: true } });
await prisma.tenant.update({ where: { id: t.id }, data: { stripeConnectAccountId: "acct_audit_b_fake", stripeOnboardingComplete: true, minimumOrderAmount: 0 } });
const W = <T,>(f: (tx: any) => Promise<T>) => withTenantContext(t.id, f);
const base = await W((tx) => tx.user.findFirstOrThrow({ where: { tenantId: t.id, email: "farmer@agrosphere.com" }, select: { passwordHash: true } }));
const em = "auditb" + (process.env.CUST ?? "0") + "@example.test";
let cust = await W((tx) => tx.user.findFirst({ where: { tenantId: t.id, email: em }, select: { id: true, email: true } }));
if (!cust) cust = await W((tx) => tx.user.create({ data: { tenantId: t.id, roles: ["customer"], name: "Audit B " + em, email: em, passwordHash: base.passwordHash, emailVerified: new Date() }, select: { id: true, email: true } }));
console.log("customer", cust.email);
const prods = await W((tx) => tx.product.findMany({ where: { tenantId: t.id, isActive: true, archivedAt: null }, select: { id: true, name: true, price: true, stock: true, requiresApplicatorCredential: true }, take: 40 }));
const normal = prods.find((p) => !p.requiresApplicatorCredential && p.stock >= 5)!;
const restricted = prods.find((p) => p.requiresApplicatorCredential);
console.log("normal", normal.name, normal.price.toString(), normal.stock, "restricted", restricted?.name);
const c = new Client(SUB);
check("login", (await c.login(cust.email, "AgroDemo2026!")) === 200);
async function setCart(items: { productId: string; quantity: number }[]) {
  await withTenantContext(t.id, async (tx) => {
    let cart = await tx.cart.findFirst({ where: { tenantId: t.id, customerId: cust.id } });
    if (!cart) cart = await tx.cart.create({ data: { tenantId: t.id, customerId: cust.id } });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    for (const i of items) await tx.cartItem.create({ data: { cartId: cart.id, ...i } });
  });
}
const post = (body: unknown, h: Record<string, string> = { "idempotency-key": idem() }, o = {}) => c.req("POST", "/api/storefront/checkout/create-session", body, h, o);
await setCart([]);
let r = await post({ shippingAddress: ADDR });
check("J-216/empty cart 400", r.status === 400 && r.json?.error === "cart_empty", r.text.slice(0, 120));
await setCart([{ productId: normal.id, quantity: 2 }]);
r = await post({ shippingAddress: ADDR }, {});
check("J-223/missing idem key 400", r.status === 400, r.text.slice(0, 100));
r = await post({ shippingAddress: ADDR }, { "idempotency-key": idem() }, { origin: false });
check("CSRF no-origin 403", r.status === 403, String(r.status));
r = await c.req("POST", "/api/storefront/checkout/create-session", { shippingAddress: ADDR }, { "idempotency-key": idem(), origin: "http://evil.example" }, { origin: false });
check("CSRF evil-origin 403", r.status === 403, String(r.status));
r = await post({ shippingAddress: { ...ADDR, phone: "abc", fullName: "" } });
check("address validation 400", r.status === 400 && r.json?.fieldErrors, r.text.slice(0, 160));
await setCart([{ productId: normal.id, quantity: normal.stock + 5 }]);
r = await post({ shippingAddress: ADDR });
check("J-222/insufficient 409", r.status === 409 && r.json?.items?.[0]?.available === normal.stock, r.text.slice(0, 200));
if (restricted) {
  await setCart([{ productId: restricted.id, quantity: 1 }]);
  r = await post({ shippingAddress: ADDR });
  check("J-215/restricted no license 400", r.status === 400 && r.json?.error === "applicator_credential_required", r.text.slice(0, 120));
  r = await post({ shippingAddress: ADDR, applicatorLicenseRef: "   " });
  check("J-215/whitespace license 400", r.status === 400, String(r.status));
  r = await post({ shippingAddress: ADDR, applicatorLicenseRef: "x".repeat(500) });
  check("J-215/long license 400", r.status === 400, r.text.slice(0, 100));
}
await setCart([{ productId: normal.id, quantity: 2 }]);
r = await post({ shippingAddress: ADDR, discountCode: "BAD\u0000CODE" });
check("J-214/NUL coupon 400 not 500", r.status === 400, `${r.status} ${r.text.slice(0, 100)}`);
r = await post({ shippingAddress: ADDR, discountCode: "NOPE-CODE" });
check("J-214/unknown coupon 400", r.status === 400 && r.json?.error === "discount_invalid", r.text.slice(0, 120));
r = await post({ shippingAddress: ADDR, customerTaxId: "<script>" });
check("taxid validation", r.status === 400, r.text.slice(0, 100));
const before = await W((tx) => tx.order.count({ where: { tenantId: t.id, status: "pending" } }));
r = await post({ shippingAddress: ADDR });
console.log("REAL SESSION CREATE (fake connect acct):", r.status, r.text.slice(0, 250));
const after = await W((tx) => tx.order.count({ where: { tenantId: t.id, status: "pending" } }));
check("J-224/Stripe error mid-checkout clean (no orphan pending, friendly error)", [422, 502].includes(r.status) && after === before, `status ${r.status} pending ${before}->${after}`);
await prisma.$disconnect();

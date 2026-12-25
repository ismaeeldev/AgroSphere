// DEV-ONLY (audit B round 4): HTTP live checks on throwaway demo tenant abt4 (prod build :3300, not rebuilt).
//   npx tsx --env-file=.env.local scripts/audit/audit-b4-live.mts
import { randomBytes } from "node:crypto";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const { Client, check, ADDR } = await import("./audit-b-lib.mts");
const { signMarketingUnsubToken } = await import("../../lib/cart-recovery/unsubscribe");
const SUB = "abt4";
const XSS = `<script>alert(1)</script><img src=x onerror=alert(2)>`;
try {
  await deleteThrowawayDemoTenant(SUB).catch(() => {});
  const r = await provisionDemoTenant({ subdomain: SUB, trigger: "test" });
  const tenantId = r.tenantId;
  const c = new Client(SUB);
  const pw = "Ab-" + randomBytes(8).toString("hex") + "!Z";
  const email = `b4-${Date.now()}@example.test`;

  // signup page opt-in checkbox
  const sp = await c.req("GET", "/signup");
  check("signup-optin-checkbox", sp.status === 200 && /items left in my cart/.test(sp.text) && /id="marketing"/.test(sp.text), `status ${sp.status}`);

  const su = await c.req("POST", "/api/customer/signup", { name: `Eve ${XSS}`, email, password: pw, marketingOptIn: true });
  check("signup", su.status < 300, `status ${su.status} ${JSON.stringify(su.json).slice(0, 80)}`);
  const user = await prisma.user.findFirst({ where: { tenantId, email }, select: { id: true, name: true, marketingOptIn: true, emailVerified: true } });
  check("signup-stored", !!user, `marketingOptIn=${user?.marketingOptIn} verified=${!!user?.emailVerified}`);
  const lg = await c.login(email, pw);
  check("login-unverified", lg === 200, `status ${lg}`);

  // XSS: name stored raw but rendered escaped on profile page; contact message
  const prof = await c.req("GET", "/profile");
  check("xss-profile-name-escaped", prof.status === 200 && !prof.text.includes("<script>alert(1)</script>") && !/<img src=x onerror/.test(prof.text), `status ${prof.status}`);
  const cm = await c.req("POST", "/api/storefront/contact-messages", { name: XSS, email, subject: XSS, body: XSS + " hello there" });
  check("contact-message-accepted-as-text", cm.status < 300, `status ${cm.status} ${cm.text.slice(0, 100)}`);
  const exp = await c.req("POST", "/api/storefront/profile/export", {});
  check("data-export", exp.status === 200 && /email/i.test(exp.text) && !exp.text.includes("passwordHash"), `status ${exp.status} len ${exp.text.length} ct ${exp.headers.get("content-type")}`);

  // Product review (XSS) - may require a delivered order
  const prod = await withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { isActive: true }, select: { id: true } }));
  if (prod) {
    const rv = await c.req("POST", `/api/storefront/products/${prod.id}/reviews`, { rating: 5, body: XSS + " good product honestly" });
    check("review-submit", [201, 403].includes(rv.status), `status ${rv.status} ${rv.text.slice(0, 120)}`);
    const rows = await withTenantContext(tenantId, (tx) => tx.review.findMany({ where: { productId: prod.id }, select: { status: true, body: true } })).catch(() => []);
    const pp = await c.req("GET", `/products/${prod.id}`);
    check("review-xss-not-rendered-raw", !pp.text.includes("<script>alert(1)</script>") && !/<img src=x onerror/.test(pp.text), `reviews in db ${rows.length} status ${rows[0]?.status ?? "-"}`);
  }

  // unsubscribe token
  const tok = signMarketingUnsubToken(tenantId, user!.id);
  const bad = await c.req("POST", `/api/storefront/marketing/unsubscribe?token=${encodeURIComponent(tok.slice(0, -2) + "00")}`, {});
  check("unsub-tampered-rejected", bad.status >= 400, `status ${bad.status}`);
  const ok1 = await c.req("POST", `/api/storefront/marketing/unsubscribe?token=${encodeURIComponent(tok)}`, {});
  const after = await prisma.user.findFirst({ where: { id: user!.id }, select: { marketingOptIn: true } });
  check("unsub-valid-token", ok1.status < 300 && after?.marketingOptIn === false, `status ${ok1.status} optIn=${after?.marketingOptIn}`);
  const ok2 = await c.req("POST", `/api/storefront/marketing/unsubscribe?token=${encodeURIComponent(tok)}`, {});
  check("unsub-idempotent", ok2.status < 300, `status ${ok2.status}`);

  // checkout as unverified (prod not rebuilt: records current behaviour; SD-316 fix needs rebuild)
  const cs = await c.req("POST", "/api/storefront/checkout/create-session", { shippingAddress: ADDR }, { "idempotency-key": crypto.randomUUID() });
  console.log("INFO create-session unverified ->", cs.status, cs.json?.error);

  // suspended notice
  await prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.demo_maintenance','true',true)`; await tx.$executeRaw`UPDATE "Tenant" SET status='suspended' WHERE id=${tenantId}`; });
  await new Promise((s) => setTimeout(s, 1500));
  const sus = await new Client(SUB).req("GET", "/");
  console.log("INFO suspended status", sus.status);
  check("suspended-notice-text", /temporarily unavailable/i.test(sus.text) && /check back later/i.test(sus.text), `status ${sus.status}`);
  await prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.demo_maintenance','true',true)`; await tx.$executeRaw`UPDATE "Tenant" SET status='active' WHERE id=${tenantId}`; });
} catch (e) { console.error("ERR", e); } finally {
  await deleteThrowawayDemoTenant(SUB).catch((e) => console.error("purge failed", String(e).slice(0, 200)));
  const left = await prisma.tenant.count({ where: { subdomain: SUB } });
  console.log("leftover tenants", left);
  await prisma.$disconnect();
}

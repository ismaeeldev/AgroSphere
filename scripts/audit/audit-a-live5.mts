// DEV-ONLY (audit A) part 5: Start-plan -> Stripe Checkout as the v1 owner; status links; Stripe test customer cleanup.
import { chromium } from "playwright";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { withBrowserLock, log } from "../superadmin/superadmin-d-live-lib.mts";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { generateTotpSecret } = await import("../../lib/mfa");
const { encrypt } = await import("../../lib/encryption");
const { signStatusToken } = await import("../../lib/application-status-token");
const OUT = "D:/WEB DEV/AgroSphere FYP/docs/audit-evidence/A";
const v1 = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "aaud-v1" } });
const v2 = await prisma.tenant.findFirstOrThrow({ where: { subdomain: { startsWith: "rejected-" }, name: "Audit A v2" } });
const PW = "Aa!" + randomBytes(9).toString("hex") + "zQ";
await withTenantContext(v1.id, (tx) => tx.user.updateMany({ where: { tenantId: v1.id, email: "delivered@resend.dev" }, data: { passwordHash: bcrypt.hashSync(PW, 10), mfaEnabled: true, mfaSecret: encrypt(generateTotpSecret()), sessionVersion: { increment: 1 } } }));
const H = "http://aaud-v1.localhost:3300";
await withBrowserLock(async () => {
  const b = await chromium.launch();
  for (const [tag, vp] of [["desktop", { width: 1280, height: 900 }], ["m390", { width: 390, height: 800 }]] as const) {
    const ctx = await b.newContext({ viewport: vp }); const q = await ctx.newPage(); q.setDefaultTimeout(120000);
    await q.goto(`${H}/dashboard/login`, { waitUntil: "networkidle" });
    await q.locator("#email").fill("delivered@resend.dev"); await q.locator("#password").fill(PW); await q.locator("button[type=submit]").click(); await q.waitForTimeout(12000);
    await q.goto(`${H}/dashboard/billing`, { waitUntil: "domcontentloaded" }); await q.waitForTimeout(8000);
    await q.screenshot({ path: `${OUT}/verify-billing-start-plan-${tag}.png` });
    const btn = q.getByRole("link", { name: "Start your monthly plan" });
    log({ step: `billing ${tag}`, url: q.url(), startPlanLink: await btn.count() });
    if (tag === "desktop" && (await btn.count())) { await btn.click(); await q.waitForTimeout(20000); log({ step: "A-001 Start plan lands on", url: q.url().slice(0, 80) }); await q.screenshot({ path: `${OUT}/verify-stripe-checkout.png` }); }
    await ctx.close();
  }
  await b.close();
});
const g = async (u: string) => { const r = await fetch(u, { redirect: "manual" }); const t = await r.text(); return { status: r.status, loc: r.headers.get("location")?.slice(0, 80), reason: /could not be verified/.test(t), notFound: /Link not found/.test(t) }; };
log({ step: "A-002 status rejected", ...(await g(`http://localhost:3300/get-started/status?token=${signStatusToken(v2.id)}`)) });
log({ step: "A-002 status approved", ...(await g(`http://localhost:3300/get-started/status?token=${signStatusToken(v1.id)}`)) });
log({ step: "A-002 status tampered", ...(await g(`http://localhost:3300/get-started/status?token=${signStatusToken(v1.id).slice(0, -3)}abc`)) });
const { getStripe } = await import("../../lib/stripe/client");
const st = getStripe();
for (const t of await prisma.tenant.findMany({ where: { subdomain: { startsWith: "aaud" }, stripeCustomerId: { not: null } }, select: { stripeCustomerId: true } })) await st.customers.del(t.stripeCustomerId!).then(() => log({ step: "stripe customer deleted", id: t.stripeCustomerId })).catch((e) => log({ step: "stripe del failed", e: String(e).slice(0, 80) }));
console.log("DONE");
await prisma.$disconnect();

// DEV-ONLY (audit A) part 3: owner MFA enrolment, billing page, Stripe Connect redirect (test mode), finance/payout view, upgrade request, mobile.
import { chromium } from "playwright";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { generate } from "otplib";
import { withBrowserLock, log } from "../superadmin/superadmin-d-live-lib.mts";
const { prisma } = await import("../../lib/prisma");
const OUT = "D:/WEB DEV/AgroSphere FYP/docs/audit-evidence/A";
const appr = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "aaud-appr" } });
const { generateTotpSecret } = await import("../../lib/mfa");
const { encrypt } = await import("../../lib/encryption");
const SECRET = generateTotpSecret();
const PW = "Aa!" + randomBytes(9).toString("hex") + "zQ";
await prisma.$executeRaw`SELECT set_config('app.tenant_id', ${appr.id}, false)`.catch(() => {});
const { withTenantContext } = await import("../../lib/auth-db");
await withTenantContext(appr.id, (tx) => tx.user.updateMany({ where: { tenantId: appr.id, email: "delivered@resend.dev" }, data: { passwordHash: bcrypt.hashSync(PW, 10), mfaEnabled: true, mfaSecret: encrypt(SECRET), sessionVersion: { increment: 1 } } }));
const H = "http://aaud-appr.localhost:3300";
const txt = async (p: import("playwright").Page, n = 300) => (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, n);
async function login(p: import("playwright").Page, secret?: string) {
  await p.goto(`${H}/dashboard/login`, { waitUntil: "networkidle" });
  await p.locator("#email").fill("delivered@resend.dev"); await p.locator("#password").fill(PW);
  await p.locator("button[type=submit]").click();
  await p.waitForTimeout(10000);
  await p.screenshot({ path: `${OUT}/owner-login-after-submit.png` });
  log({ step: "after login submit", url: p.url(), text: await txt(p, 500), inputs: await p.locator("input").evaluateAll((els) => els.map((e) => `${e.id}|${e.getAttribute("autocomplete")}|${e.getAttribute("inputmode")}|${e.type}`)) });
}
await withBrowserLock(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  const secret = SECRET;
  await login(p);
  log({ step: "relogin", url: p.url() });
  await p.goto(`${H}/dashboard/billing`, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(10000);
  log({ step: "billing first hit", url: p.url(), text: await txt(p, 300), inputs: await p.locator("input").evaluateAll((els) => els.map((e) => `${e.id}|${e.getAttribute("autocomplete")}|${e.getAttribute("inputmode")}`)) });
  await p.screenshot({ path: `${OUT}/owner-billing-mfa-gate.png` });
  const oc = p.locator("input[inputmode=numeric], input[autocomplete=one-time-code]").first();
  if (await oc.isVisible().catch(() => false)) { await oc.fill(await generate({ secret })); await p.keyboard.press("Enter"); await p.waitForTimeout(10000); }
  log({ step: "billing", url: p.url(), text: await txt(p, 700) });
  await p.screenshot({ path: `${OUT}/owner-billing-desktop.png`, fullPage: true });
  // upgrade request (ticket)
  const up = p.getByRole("button", { name: /request|upgrade/i }).first();
  log({ step: "upgrade button visible", v: await up.isVisible().catch(() => false), has_start_plan_button: await p.getByText("Start your monthly plan").count() });
  // Connect
  await p.goto(`${H}/api/dashboard/billing/stripe/connect`, { waitUntil: "domcontentloaded" }).catch((e) => log({ step: "connect nav err", e: String(e).slice(0, 120) }));
  await p.waitForTimeout(15000);
  log({ step: "connect landing", url: p.url().slice(0, 120), text: await txt(p, 260) });
  await p.screenshot({ path: `${OUT}/owner-connect-stripe.png` });
  await p.goto(`${H}/dashboard/finance`, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(10000);
  log({ step: "finance/payouts", url: p.url(), text: await txt(p, 500) });
  await p.screenshot({ path: `${OUT}/owner-finance.png`, fullPage: true });
  // mobile
  await p.setViewportSize({ width: 390, height: 800 });
  await p.goto(`${H}/dashboard/billing`, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(8000);
  log({ step: "billing mobile overflow", over: await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) });
  await p.screenshot({ path: `${OUT}/owner-billing-m390.png`, fullPage: true });
  await b.close();
});
const t = await prisma.tenant.findUnique({ where: { id: appr.id }, select: { stripeConnectAccountId: true, stripeOnboardingComplete: true, stripeCustomerId: true } });
log({ step: "tenant stripe state", ...t });
console.log("DONE");
await prisma.$disconnect();

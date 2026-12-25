// DEV-ONLY (audit A) part 4: post-rebuild re-verification of A-001 (customer at approval + Start plan -> Stripe Checkout), A-002 (signup submit + status link),
// A-003 (rejected subdomain released), A-004 (over-quota downgrade guard). SA_CREDS=<scratchpad test-superadmin.json>
import { chromium } from "playwright";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { login, freshCode, withBrowserLock, log } from "../superadmin/superadmin-d-live-lib.mts";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const OUT = "D:/WEB DEV/AgroSphere FYP/docs/audit-evidence/A";
const mk = (s: string) => ({ name: `Audit A ${s}`, subdomain: `aaud-${s}`, businessCategory: "Synthetic test data", businessRegistrationNumber: "REG-1", plan: "business", ownerName: "Audit Owner", ownerEmail: "delivered@resend.dev", status: "pending", pendingSince: new Date() });
for (const s of ["v1", "v2"]) await prisma.tenant.deleteMany({ where: { subdomain: `aaud-${s}` } });
const v1 = await prisma.tenant.create({ data: mk("v1") as never });
const v2 = await prisma.tenant.create({ data: mk("v2") as never });
const PW = "Aa!" + randomBytes(9).toString("hex") + "zQ";
async function stepUp(p: import("playwright").Page) {
  const input = p.locator("#step-up-code");
  if (await input.waitFor({ timeout: 30000 }).then(() => true, () => false)) { await input.fill(await freshCode()); await p.keyboard.press("Enter"); await input.waitFor({ state: "hidden", timeout: 60000 }).catch(() => {}); }
}
const O = "http://admin.localhost:3300";
await withBrowserLock(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  await login(p);
  await p.goto(`${O}/super-admin/tenants/${v1.id}`, { waitUntil: "domcontentloaded" });
  for (const l of [/trademark database/, /official business registry/, /regulatory self-declaration/]) await p.getByText(l).first().click();
  await p.getByRole("button", { name: /^Approve/ }).click();
  await p.getByRole("button", { name: "Confirm approval" }).click();
  await stepUp(p); await p.waitForTimeout(40000);
  // A-004: over-quota downgrade (business -> standard with 9 seats), step-up is fresh (10 min)
  await prisma.tenant.update({ where: { id: v1.id }, data: { staffSeatsUsed: 9 } });
  const post = async (body: object) => { const r = await ctx.request.post(`${O}/api/super-admin/tenants/${v1.id}/update`, { data: body, headers: { Origin: O, "Content-Type": "application/json" } }); return { status: r.status(), body: (await r.text()).slice(0, 260) }; };
  log({ step: "A-004 downgrade over quota", ...(await post({ plan: "standard" })) });
  await prisma.tenant.update({ where: { id: v1.id }, data: { staffSeatsUsed: 2 } });
  log({ step: "A-004 downgrade within quota", ...(await post({ plan: "standard" })) });
  // reject v2
  await p.goto(`${O}/super-admin/tenants/${v2.id}`, { waitUntil: "domcontentloaded" });
  await p.getByRole("button", { name: "Reject Application" }).click();
  await p.getByLabel("Rejection reason").fill("Registration number could not be verified (audit A re-verify).");
  await p.getByRole("button", { name: /Reject/ }).last().click();
  await stepUp(p); await p.waitForTimeout(15000);
  await ctx.close();
  const a = await prisma.tenant.findUnique({ where: { id: v1.id }, select: { status: true, plan: true, stripeCustomerId: true, stripeSubscriptionId: true } });
  log({ step: "A-001 after approval", ...a });
  const r = await prisma.tenant.findUnique({ where: { id: v2.id }, select: { status: true, subdomain: true } });
  log({ step: "A-003 after reject", ...r });
  // owner: set password, login, click Start your monthly plan
  await withTenantContext(v1.id, (tx) => tx.user.updateMany({ where: { tenantId: v1.id, email: "delivered@resend.dev" }, data: { passwordHash: bcrypt.hashSync(PW, 10) } }));
  const H = "http://aaud-v1.localhost:3300";
  const oc = await b.newContext({ viewport: { width: 1280, height: 900 } }); const q = await oc.newPage(); q.setDefaultTimeout(120000);
  await q.goto(`${H}/dashboard/login`, { waitUntil: "networkidle" });
  await q.locator("#email").fill("delivered@resend.dev"); await q.locator("#password").fill(PW); await q.locator("button[type=submit]").click(); await q.waitForTimeout(12000);
  await q.goto(`${H}/dashboard/billing`, { waitUntil: "domcontentloaded" }); await q.waitForTimeout(8000);
  log({ step: "billing url (MFA gate?)", url: q.url() });
  await q.screenshot({ path: `${OUT}/verify-owner-billing-start-plan.png` });
  const btn = q.getByRole("link", { name: "Start your monthly plan" });
  if (await btn.count()) { await btn.click(); await q.waitForTimeout(20000); log({ step: "A-001 start plan -> ", url: q.url().slice(0, 90) }); await q.screenshot({ path: `${OUT}/verify-stripe-checkout.png` }); }
  await b.close();
});
const v1s = await prisma.tenant.findUnique({ where: { id: v1.id }, select: { stripeCustomerId: true, plan: true } });
log({ step: "v1 final", ...v1s });
// A-003 reapply same subdomain + A-002 status link
const H2 = { Origin: "http://localhost:3300", "Content-Type": "application/json" };
const sd = await fetch("http://localhost:3300/api/get-started/save-draft", { method: "POST", headers: H2, body: JSON.stringify({ companyName: "Audit A V2 retry", desiredSubdomain: "aaud-v2", ownerName: "Audit Owner", ownerEmail: "delivered@resend.dev", businessCategory: "Synthetic test data", businessRegistrationNumber: "REG-FIXED", selectedPlan: "standard" }) });
const cookie = (sd.headers.get("set-cookie") ?? "").split(";")[0];
const sub = await fetch("http://localhost:3300/api/get-started/submit", { method: "POST", headers: { ...H2, Cookie: cookie }, body: JSON.stringify({ acceptedTerms: true }) });
const sj = (await sub.json()) as { statusUrl?: string };
log({ step: "A-003/A-002 reapply same subdomain", status: sub.status, hasStatusUrl: !!sj.statusUrl });
if (sj.statusUrl) { const sp = await fetch(sj.statusUrl.replace(/^https:/, "http:")); const t = await sp.text(); log({ step: "A-002 status page", status: sp.status, pending: /Under review/.test(t) }); }
console.log("DONE");
await prisma.$disconnect();

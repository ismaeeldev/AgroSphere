// DEV-ONLY (audit A) live flow: seed pending tenants, approve/reject through the real super-admin UI (TOTP step-up), then probe tenant host status,
// invite link, status token. SA_CREDS=<scratchpad test-superadmin.json>.  npx tsx --env-file=.env.local scripts/audit/audit-a-live.mts
import { chromium } from "playwright";
import { login, freshCode, withBrowserLock, log } from "../superadmin/superadmin-d-live-lib.mts";
const { prisma } = await import("../../lib/prisma");
async function stepUpIfPrompted(p: import("playwright").Page) {
  const input = p.locator("#step-up-code");
  if (await input.waitFor({ timeout: 30000 }).then(() => true, () => false)) { await input.fill(await freshCode()); await p.keyboard.press("Enter"); await input.waitFor({ state: "hidden", timeout: 60000 }).catch(() => {}); }
}
const OUT = "D:/WEB DEV/AgroSphere FYP/docs/audit-evidence/A";
const mk = (s: string) => ({ name: `Audit A ${s}`, subdomain: `aaud-${s}`, businessCategory: "Synthetic test data", businessRegistrationNumber: "REG-1", plan: "standard", ownerName: "Audit Owner", ownerEmail: "delivered@resend.dev", status: "pending", pendingSince: new Date() });
const appr = (await prisma.tenant.findUnique({ where: { subdomain: "aaud-appr" } })) ?? (await prisma.tenant.create({ data: mk("appr") as never }));
const rej = (await prisma.tenant.findUnique({ where: { subdomain: "aaud-rej" } })) ?? (await prisma.tenant.create({ data: mk("rej") as never }));
const body = async (u: string) => { const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(120000) }); const t = await r.text(); return { status: r.status, loc: r.headers.get("location"), text: t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 220) }; };
log({ step: "pending storefront", ...(await body("http://aaud-appr.localhost:3300/")) });
log({ step: "pending dashboard", ...(await body("http://aaud-appr.localhost:3300/dashboard/login")) });
log({ step: "pending api", ...(await body("http://aaud-appr.localhost:3300/api/storefront/products")) });
await withBrowserLock(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  await login(p);
  // approve
  await p.goto(`http://admin.localhost:3300/super-admin/tenants/${appr.id}`, { waitUntil: "domcontentloaded" });
  for (const l of [/trademark database/, /official business registry/, /regulatory self-declaration/]) await p.getByText(l).first().click();
  await p.screenshot({ path: `${OUT}/approve-1-checked.png` });
  await p.getByRole("button", { name: /^Approve/ }).click();
  await p.getByRole("button", { name: "Confirm approval" }).click();
  await stepUpIfPrompted(p);
  await p.waitForTimeout(45000);
  await p.screenshot({ path: `${OUT}/approve-2-done.png` });
  if ((await prisma.tenant.findUnique({ where: { id: rej.id }, select: { status: true } }))?.status === "pending") {
  await p.goto(`http://admin.localhost:3300/super-admin/tenants/${rej.id}`, { waitUntil: "domcontentloaded" });
  await p.getByRole("button", { name: "Reject Application" }).click();
  await p.getByLabel("Rejection reason").fill("Registration number could not be verified (audit A test).");
  await p.getByRole("button", { name: /Reject/ }).last().click();
  await stepUpIfPrompted(p);
  await p.waitForTimeout(12000);
  await p.screenshot({ path: `${OUT}/reject-done.png` });
  }
  await b.close();
});
const a = await prisma.tenant.findUnique({ where: { id: appr.id }, select: { status: true, stripeCustomerId: true, stripeSubscriptionId: true, priceLockedAt: true, inviteEmailFailedAt: true } });
const r = await prisma.tenant.findUnique({ where: { id: rej.id }, select: { status: true, rejectionReason: true, subdomainRetired: true } });
log({ step: "after review", approved: a, rejected: r });
const aud = await prisma.auditLog.findMany({ where: { targetId: { in: [appr.id, rej.id] } }, select: { action: true } });
log({ step: "audit rows", actions: aud.map((x) => x.action) });
console.log(JSON.stringify({ apprId: appr.id, rejId: rej.id }));
await prisma.$disconnect();

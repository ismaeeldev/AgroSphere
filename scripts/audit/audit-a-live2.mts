// DEV-ONLY (audit A) part 2: invite link (mint via the same createTenantResetToken the approval email uses), password set, first login,
// expiry/reuse, status tokens, SD-113 reapply, legal acceptance versions. Needs aaud-appr (approved) and aaud-rej (rejected) from audit-a-live.mts.
import { chromium } from "playwright";
import { randomBytes } from "node:crypto";
import { withBrowserLock, log } from "../superadmin/superadmin-d-live-lib.mts";
const { prisma } = await import("../../lib/prisma");
const { signStatusToken } = await import("../../lib/application-status-token");
const { createTenantResetToken } = await import("../../lib/password-reset");
const { withPlatformContext } = await import("../../lib/auth-db");
const OUT = "D:/WEB DEV/AgroSphere FYP/docs/audit-evidence/A";
const appr = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "aaud-appr" } });
const rej = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "aaud-rej" } });
const H = "http://aaud-appr.localhost:3300";
const PW = "Aa!" + randomBytes(9).toString("hex") + "zQ";
const tok = await createTenantResetToken("delivered@resend.dev", appr.id);
if (!tok) throw new Error("no owner user: approval did not create the owner");
const row = await prisma.passwordResetToken.findFirst({ where: { userId: tok.userId }, orderBy: { createdAt: "desc" } });
log({ step: "invite token lifetime (min)", minutes: row ? Math.round((row.expiresAt.getTime() - row.createdAt.getTime()) / 60000) : null });
const fetchTxt = async (u: string) => { const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(120000) }); const t = await r.text(); return { status: r.status, loc: r.headers.get("location"), text: t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 260) }; };
// status tokens
log({ step: "status approved", ...(await fetchTxt(`http://localhost:3300/get-started/status?token=${signStatusToken(appr.id)}`)) });
log({ step: "status rejected", ...(await fetchTxt(`http://localhost:3300/get-started/status?token=${signStatusToken(rej.id)}`)) });
log({ step: "status tampered", ...(await fetchTxt(`http://localhost:3300/get-started/status?token=${signStatusToken(rej.id).slice(0, -3)}abc`)) });
log({ step: "status no token", ...(await fetchTxt(`http://localhost:3300/get-started/status`)) });
// legal acceptance + published docs
const docs = await prisma.legalDocument.findMany({ select: { type: true, version: true, publishedAt: true }, orderBy: [{ type: "asc" }, { version: "desc" }] });
log({ step: "legal docs", docs: docs.map((d) => `${d.type} v${d.version} ${d.publishedAt ? "pub" : "unpub"}`) });
const acc = await withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: "tenant_terms_accepted" }, orderBy: { createdAt: "desc" }, take: 3, select: { metadata: true } }));
log({ step: "terms acceptance rows", rows: acc.map((a) => JSON.stringify(a.metadata)) });
await withBrowserLock(async () => {
  const b = await chromium.launch();
  for (const [tag, vp] of [["desktop", { width: 1280, height: 900 }], ["m390", { width: 390, height: 800 }]] as const) {
    const ctx = await b.newContext({ viewport: vp }); const p = await ctx.newPage(); p.setDefaultTimeout(120000);
    const t = tag === "desktop" ? tok.rawToken : (await createTenantResetToken("delivered@resend.dev", appr.id))!.rawToken;
    await p.goto(`${H}/reset-password?token=${t}`, { waitUntil: "networkidle" });
    await p.screenshot({ path: `${OUT}/invite-${tag}-1-setpw.png` });
    await p.locator("#rp-password").fill(PW); await p.locator("#rp-confirm").fill(PW);
    await p.getByRole("button", { name: /save|set|reset|update/i }).last().click();
    await p.waitForTimeout(8000);
    log({ step: `set password ${tag}`, url: p.url(), text: (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200) });
    await p.screenshot({ path: `${OUT}/invite-${tag}-2-after.png` });
    // reuse same token
    await p.goto(`${H}/reset-password?token=${t}`, { waitUntil: "networkidle" });
    log({ step: `reuse used token ${tag}`, text: (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 160) });
    // login
    await p.goto(`${H}/dashboard/login`, { waitUntil: "networkidle" });
    await p.locator("#email").fill("delivered@resend.dev"); await p.locator("#password").fill(PW);
    await p.locator("button[type=submit]").click();
    await p.waitForTimeout(15000);
    log({ step: `first login ${tag}`, url: p.url(), text: (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 300) });
    await p.screenshot({ path: `${OUT}/firstlogin-${tag}.png` });
    if (tag === "desktop") {
      for (const path of ["/dashboard", "/dashboard/billing", "/dashboard/setup"]) {
        await p.goto(`${H}${path}`, { waitUntil: "domcontentloaded" }).catch(() => {}); await p.waitForTimeout(6000);
        log({ step: `visit ${path}`, url: p.url(), text: (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 260) });
        await p.screenshot({ path: `${OUT}/owner${path.replace(/\//g, "-")}.png` });
      }
    }
    await ctx.close();
  }
  // expired token
  const ex = (await createTenantResetToken("delivered@resend.dev", appr.id))!;
  await prisma.passwordResetToken.updateMany({ where: { userId: ex.userId, usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  await p.goto(`${H}/reset-password?token=${ex.rawToken}`, { waitUntil: "networkidle" });
  log({ step: "expired invite", text: (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200) });
  await p.screenshot({ path: `${OUT}/invite-expired.png` });
  await b.close();
});
console.log("DONE");
await prisma.$disconnect();

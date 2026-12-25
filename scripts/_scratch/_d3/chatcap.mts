/* eslint-disable @typescript-eslint/no-explicit-any -- dev QA script */
// DEV-ONLY (C-008 live check): temporarily sets the PLATFORM feature flag business/ai-chat-messages to 300, fills the throwaway tenant d3b's
// billing period with 300 visitor messages, drives the real storefront chat widget in Chromium and records the status/body and the message the
// visitor sees. ALWAYS restores the flag in finally. No LLM call is made (the cap check runs before any paid call).
//   npx tsx --env-file=.env.local scripts/_scratch/_live-chat.mts
import { createRequire } from "node:module";
import { chromium } from "playwright";
const require = createRequire(import.meta.url);
const { withBrowserLock } = require("C:/Users/User/AppData/Local/Temp/claude/d--WEB-DEV-AgroSphere-FYP/affe8b82-f0df-4ae0-b4a5-4ac19b1d32a8/scratchpad/browserlock.cjs");
const { prisma } = await import("../../../lib/prisma");
const { withTenantContext } = await import("../../../lib/auth-db");
const SHOT = process.env.VLV_SHOT ?? "chat-cap-d3.png";
const BASE = "http://d3b.localhost:3300";
const LIMIT = 3;
const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "d3b" }, select: { id: true, plan: true } });
const tplan = t.plan;
const old = await prisma.featureFlag.findUniqueOrThrow({ where: { tier_featureKey: { tier: tplan, featureKey: "ai-chat-messages" } } });
console.log("original flag", JSON.stringify({ enabled: old.enabled, numericLimit: old.numericLimit }));
try {
  await prisma.featureFlag.update({ where: { id: old.id }, data: { numericLimit: LIMIT } });
  console.log("flag set to", LIMIT, "- waiting 75 s for the flag caches");
  await new Promise((r) => setTimeout(r, 75000));
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      const page = await ctx.newPage();
      page.setDefaultTimeout(60000);
      await page.goto(BASE + "/", { waitUntil: "load", timeout: 120000 });
      await page.getByRole("button", { name: /Open .* chat/ }).first().click();
      await page.getByRole("button", { name: "I Understand" }).click();
      await page.getByLabel("Your message").waitFor();
      const sess = await withTenantContext(t.id, (tx) => tx.chatSession.create({ data: { tenantId: t.id, anonymousId: "d3-capfill-" + Date.now(), sessionId: "d3-capfill-" + Date.now() } }));
      await withTenantContext(t.id, (tx) => tx.chatMessage.createMany({ data: Array.from({ length: LIMIT }, () => ({ chatSessionId: sess.id, role: "user" as const, content: "vlv fill", sourceChunkIds: [] })) }), { timeout: 120000 });
      console.log("inserted", LIMIT, "user messages into session", sess.id);
      await page.getByLabel("Your message").fill("How do I protect my maize from armyworm?");
      const respP = page.waitForResponse((r) => r.url().endsWith("/api/chat") && r.request().method() === "POST");
      respP.catch(() => undefined);
      await page.getByLabel("Your message").press("Enter");
      const resp = await respP;
      const body = await resp.text();
      console.log("API", resp.status(), body.slice(0, 300));
      await page.waitForTimeout(1500);
      const convo = await page.getByLabel("Conversation").innerText();
      console.log("WIDGET TEXT>>>" + convo.replace(/\s+/g, " ").slice(0, 600) + "<<<");
      await page.screenshot({ path: SHOT });
      console.log("screenshot", SHOT);
    } catch (e) { console.log("STEP ERROR", String(e).slice(0, 400)); } finally { await browser.close(); }
  });
} finally {
  await prisma.featureFlag.update({ where: { id: old.id }, data: { numericLimit: old.numericLimit, enabled: old.enabled } });
  const back = await prisma.featureFlag.findUniqueOrThrow({ where: { id: old.id } });
  console.log("flag restored", JSON.stringify({ enabled: back.enabled, numericLimit: back.numericLimit }));
  await prisma.$disconnect();
}

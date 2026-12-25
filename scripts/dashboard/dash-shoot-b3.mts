// DEV-ONLY: batch-3 screenshots. usage: npx tsx scripts/dashboard/dash-shoot-b3.mts [slug ...]  (auth pages use a fresh context)
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const auth = process.env.DASH_AUTH ?? "../docs/screenshots/dashboard/.auth.json";
const suffix = process.env.DASH_SUFFIX ?? ""; // e.g. "-locked" for the throwaway tenant on a lower plan
const host = new URL(base).hostname;
const PAGES: Record<string, { path: string; anon?: boolean }> = {
  "ai-chat-logs": { path: "/dashboard/ai/chat-logs" },
  "ai-diagnosis-log": { path: "/dashboard/ai/diagnosis-log" },
  "ai-diagnosis-rules": { path: "/dashboard/ai/diagnosis-rules" },
  "ai-documents": { path: "/dashboard/ai/documents" },
  "ai-settings": { path: "/dashboard/ai/settings" },
  agents: { path: "/dashboard/agents" },
  "agents-new": { path: "/dashboard/agents?add=1" },
  support: { path: "/dashboard/support" },
  "support-inbox": { path: "/dashboard/support-inbox" },
};
const only = process.argv.slice(2);
const widths = [1440, 1280, 1024, 768, 390];
const browser = await chromium.launch();
try {
  for (const [slug, p] of Object.entries(PAGES)) {
    if (only.length && !only.includes(slug)) continue;
    mkdirSync(`../docs/screenshots/dashboard/${slug}${suffix}`, { recursive: true });
    for (const theme of ["light", "dark"]) {
      const ctx = await browser.newContext(p.anon ? {} : { storageState: auth });
      await ctx.addCookies([{ name: "dash-theme", value: theme, domain: host, path: "/" }]);
      const page = await ctx.newPage();
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const w of widths) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(base + p.path, { timeout: 240000, waitUntil: "load" });
        await page.waitForFunction(() => !document.querySelector('[data-slot=skeleton], [aria-busy=true]'), null, { timeout: 90000 }).catch(() => console.log("still loading"));
        await page.waitForTimeout(1200);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        await page.screenshot({ path: `../docs/screenshots/dashboard/${slug}${suffix}/${theme}-${w}.png`, fullPage: true });
        console.log(slug, theme, w, page.url().replace(base, ""), overflow ? "H-OVERFLOW" : "ok");
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); }

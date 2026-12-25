// DEV-ONLY: batch-2 screenshots. usage: npx tsx scripts/dashboard/dash-shoot-b2.mts [slug ...]  (auth pages use a fresh context)
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const auth = "../docs/screenshots/dashboard/.auth.json";
const PAGES: Record<string, { path: string; anon?: boolean }> = {
  staff: { path: "/dashboard/staff" },
  "staff-invite": { path: "/dashboard/staff?invite=1" },
  billing: { path: "/dashboard/billing" },
  "billing-stripe-return": { path: "/dashboard/billing/stripe/return" },
  audit: { path: "/dashboard/audit" },
  login: { path: "/dashboard/login", anon: true },
  "accept-invite": { path: "/dashboard/accept-invite?token=bad", anon: true },
  "403": { path: "/dashboard/403" },
  "mfa-required": { path: "/dashboard/mfa-required" },
};
const only = process.argv.slice(2);
const widths = [1440, 1280, 1024, 768, 390];
const browser = await chromium.launch();
try {
  for (const [slug, p] of Object.entries(PAGES)) {
    if (only.length && !only.includes(slug)) continue;
    mkdirSync(`../docs/screenshots/dashboard/${slug}`, { recursive: true });
    for (const theme of ["light", "dark"]) {
      const ctx = await browser.newContext(p.anon ? {} : { storageState: auth });
      await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
      const page = await ctx.newPage();
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const w of widths) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(base + p.path, { timeout: 240000, waitUntil: "load" });
        await page.waitForTimeout(2500);
        await page.waitForLoadState("networkidle").catch(() => {});
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1).catch(() => false);
        await page.screenshot({ path: `../docs/screenshots/dashboard/${slug}/${theme}-${w}.png`, fullPage: true });
        console.log(slug, theme, w, page.url().replace(base, ""), overflow ? "H-OVERFLOW" : "ok");
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); }

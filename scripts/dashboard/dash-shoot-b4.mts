// DEV-ONLY: batch-4 screenshots. usage: npx tsx scripts/dashboard/dash-shoot-b3.mts [slug ...]  (auth pages use a fresh context)
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const auth = "../docs/screenshots/dashboard/.auth.json";
const PAGES: Record<string, { path: string; anon?: boolean }> = {
  "case-studies": { path: "/dashboard/case-studies" },
  "case-studies-new": { path: "/dashboard/case-studies/new" },
  "dosage-crops": { path: "/dashboard/dosage-calculator/crops" },
  "dosage-products": { path: "/dashboard/dosage-calculator/products" },
  "dosage-severity": { path: "/dashboard/dosage-calculator/severity" },
  staff: { path: "/dashboard/staff" },
  billing: { path: "/dashboard/billing" },
};
const only = process.argv.slice(2);
const widths = (process.env.WIDTHS ?? "1440,1280,1024,768,390").split(",").map(Number);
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
        await page.waitForFunction(() => !document.querySelector('main .animate-pulse, main [data-slot=skeleton], main [aria-busy=true]'), null, { timeout: 90000 }).catch(() => console.log("still loading"));
        await page.waitForTimeout(1200);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        await page.screenshot({ path: `../docs/screenshots/dashboard/${slug}/${theme}-${w}.png`, fullPage: true });
        console.log(slug, theme, w, page.url().replace(base, ""), overflow ? "H-OVERFLOW" : "ok");
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); }

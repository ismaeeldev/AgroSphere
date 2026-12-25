// DEV-ONLY: commerce batch-2 screenshots. usage: npx tsx scripts/dashboard/dash-shoot-commerce3.mts [slug ...] [--w=1440,390] [--theme=light]
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const auth = process.env.DASH_AUTH ?? "../docs/screenshots/dashboard/.auth.json";
const host = new URL(base).hostname;
const PAGES: Record<string, string> = {
  categories: "/dashboard/categories",
  discounts: "/dashboard/discounts",
  bundles: "/dashboard/bundles",
  "bundles-new": "/dashboard/bundles/new",
  invoices: "/dashboard/invoices",
  reviews: "/dashboard/reviews",
  subscribers: "/dashboard/subscribers",
  billing: "/dashboard/billing",
  finance: "/dashboard/finance",
};
const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const wArg = args.find((a) => a.startsWith("--w="))?.slice(4);
const tArg = args.find((a) => a.startsWith("--theme="))?.slice(8);
const widths = wArg ? wArg.split(",").map(Number) : [1440, 1280, 1024, 768, 390];
const themes = tArg ? [tArg] : ["light", "dark"];
const extra = process.env.DASH_EXTRA ?? ""; // e.g. DASH_EXTRA=products-edit=/dashboard/products/<id>/edit,customer=/dashboard/customers/<id>
for (const kv of extra.split(",").filter(Boolean)) { const [k, v] = kv.split("="); PAGES[k] = v; }
const browser = await chromium.launch();
try {
  for (const [slug, path] of Object.entries(PAGES)) {
    if (only.length && !only.includes(slug)) continue;
    mkdirSync(`../docs/screenshots/dashboard/${slug}`, { recursive: true });
    for (const theme of themes) {
      const ctx = await browser.newContext({ storageState: auth });
      await ctx.addCookies([{ name: "dash-theme", value: theme, domain: host, path: "/" }]);
      const page = await ctx.newPage();
      for (const w of widths) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(base + path, { timeout: 240000, waitUntil: "load" });
        await page.waitForTimeout(1500);
        await page.waitForFunction(() => !document.querySelector("[aria-busy=true], .animate-pulse, [data-skeleton]"), null, { timeout: 90000 }).catch(() => {});
        await page.waitForTimeout(800);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        await page.screenshot({ path: `../docs/screenshots/dashboard/${slug}/${theme}-${w}.png`, fullPage: true });
        console.log(slug, theme, w, page.url().replace(base, ""), overflow ? "H-OVERFLOW" : "ok");
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); }

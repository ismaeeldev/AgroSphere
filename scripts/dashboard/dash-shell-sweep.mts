/* eslint-disable @typescript-eslint/no-explicit-any */
// Shell sweep: gallery + one real page at 5 widths x 2 themes. Records horizontal scroll, CLS, breadcrumb text and axe contrast/aria violations.
// Run: npx tsx scripts/dashboard/dash-shell-sweep.mts [path=/dashboard/_gallery]. Needs docs/screenshots/dashboard/.auth.json (scripts/dashboard/dash-session.mts).
import fs from "node:fs";
import { chromium } from "playwright";
const path = process.argv[2] ?? "/dashboard/_gallery";
const only = process.argv[3]; // optional theme filter
const slug = path.replace(/\W+/g, "-").replace(/^-|-$/g, "");
const axeSrc = fs.readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const dir = `../docs/screenshots/dashboard/shell/${slug}`;
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"].filter((t) => !only || t === only)) for (const w of [1440, 1280, 1024, 768, 390]) {
    const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: w, height: 900 } });
    await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
    const page = await ctx.newPage();
    await page.addInitScript(() => { (window as any).__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) (window as any).__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); });
    await page.goto(`http://demo.localhost:3000${path}`, { timeout: 240000 });
    for (let i = 0; i < 4 && !(await page.locator("[data-testid=theme-switch]").first().isVisible({ timeout: 20000 }).catch(() => false)); i++) { await page.waitForTimeout(4000); await page.reload({ timeout: 240000 }); } // cold DB can return the transient "store unavailable" page
    await page.waitForTimeout(1500);
    const hs = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    const crumb = await page.evaluate(() => document.querySelector("nav[aria-label*=readcrumb]")?.textContent ?? null);
    await page.evaluate(axeSrc);
    const ax = await page.evaluate(async () => {
      const r = await (window as any).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] });
      return r.violations.map((v: any) => ({ id: v.id, n: v.nodes.length, ex: v.nodes.slice(0, 3).map((n: any) => `${n.target.join(" ")} :: ${(n.any[0]?.message ?? n.failureSummary ?? "").slice(0, 110)}`) }));
    });
    const cls = await page.evaluate(() => (window as any).__cls);
    await page.screenshot({ path: `${dir}/${theme}-${w}.png`, fullPage: false });
    console.log(JSON.stringify({ theme, w, hscroll: hs, cls: Number(cls.toFixed(4)), crumb, axe: ax }));
    await ctx.close();
  }
} finally { await browser.close(); }

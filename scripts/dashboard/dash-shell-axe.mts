/* eslint-disable @typescript-eslint/no-explicit-any */
// Shell axe sweep: pages x widths x themes (+ optional forced-colors / rtl / reduced motion via env).
// Run: MSYS_NO_PATHCONV=1 npx tsx scripts/dashboard/dash-shell-axe.mts
import fs from "node:fs";
import { chromium } from "playwright";
const axeSrc = fs.readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const pages = (process.env.PAGES ?? "/dashboard,/dashboard/analytics,/dashboard/finance,/dashboard/ai/diagnosis").split(",");
const browser = await chromium.launch();
let total = 0;
try {
  for (const theme of ["light", "dark"]) for (const W of [1440, 390]) {
    const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: W, height: 900 } });
    await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
    const page = await ctx.newPage();
    for (const p of pages) {
      await page.goto(`http://demo.localhost:3000${p}`, { timeout: 240000 });
      for (let i = 0; i < 3 && !(await page.locator("main").first().isVisible({ timeout: 40000 }).catch(() => false)); i++) await page.reload({ timeout: 240000 });
      await page.waitForTimeout(2500);
      await page.evaluate(axeSrc);
      const v = await page.evaluate(async () => (await (window as any).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice", "experimental"], rules: { "label-content-name-mismatch": { enabled: true } } })).violations.map((x: any) => `${x.id}: ${x.nodes.slice(0, 4).map((n: any) => n.html.slice(0, 140)).join(" || ")}`));
      total += v.length;
      console.log(`${theme} ${W} ${p}: ${v.length}`, v.length ? v : "");
    }
    await ctx.close();
  }
} finally { await browser.close(); }
console.log("TOTAL violations", total);

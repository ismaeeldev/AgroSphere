// DEV-ONLY: live chart verification. usage: npx tsx scripts/dashboard/dash-charts-live.mts [slug ...] [--quick]
// Per page x theme x width: screenshot, horizontal overflow, CLS, axe violations; at 1440 also chart interactions.
import { chromium, type Page } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const auth = "../docs/screenshots/dashboard/.auth.json";
const PAGES: Record<string, string> = { home: "/dashboard", analytics: "/dashboard/analytics", finance: "/dashboard/finance", diagnosis: "/dashboard/ai/diagnosis" };
const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const quick = args.includes("--quick");
const widths = quick ? [1440, 390] : [1440, 1280, 1024, 768, 390];
const axeSrc = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const settle = async (p: Page) => { await p.waitForLoadState("load").catch(() => {}); await p.waitForTimeout(3500); };

const browser = await chromium.launch();
try {
  for (const [slug, path] of Object.entries(PAGES)) {
    if (only.length && !only.includes(slug)) continue;
    mkdirSync(`../docs/screenshots/dashboard/${slug}`, { recursive: true });
    for (const theme of ["light", "dark"]) {
      const ctx = await browser.newContext({ storageState: auth, reducedMotion: "reduce" });
      await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
      await ctx.addInitScript(() => {
        (window as unknown as { __cls: number }).__cls = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries() as unknown as { hadRecentInput: boolean; value: number }[]) if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
      });
      const page = await ctx.newPage();
      for (const w of widths) {
        await page.setViewportSize({ width: w, height: 900 });
        let status = 0;
        for (let t = 0; t < 3; t++) { const r = await page.goto(base + path, { timeout: 240000, waitUntil: "load" }).catch(() => null); status = r?.status() ?? 0; if (status && status < 500) break; await page.waitForTimeout(3000); }
        await settle(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        await page.addScriptTag({ content: axeSrc }).catch(() => {});
        const axe = await page.evaluate(async () => { try { const r = await (window as unknown as { axe: { run: () => Promise<{ violations: { id: string; nodes: unknown[] }[] }> } }).axe.run(); return r.violations.map((v) => `${v.id}x${v.nodes.length}`); } catch (e) { return ["axe-error " + String(e)]; } });
        await page.screenshot({ path: `../docs/screenshots/dashboard/${slug}/${theme}-${w}.png`, fullPage: true });
        console.log(JSON.stringify({ slug, theme, w, status, url: page.url().replace(base, ""), overflow, cls: +cls.toFixed(4), axe }));
        if (w === 1440) {
          const charts = page.locator("[role=group][aria-label]").filter({ has: page.locator("svg.recharts-surface") });
          const n = await charts.count();
          console.log(JSON.stringify({ slug, theme, interactiveCharts: n }));
          if (n > 0) {
            const c = charts.first();
            await c.scrollIntoViewIfNeeded();
            const box = await c.boundingBox();
            if (box) {
              await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
              await page.waitForTimeout(500);
              await page.screenshot({ path: `../docs/screenshots/dashboard/${slug}/${theme}-1440-hover.png`, clip: { x: Math.max(0, box.x - 20), y: Math.max(0, box.y - 60), width: Math.min(1440, box.width + 40), height: box.height + 120 } });
              const tip = await page.locator("[role=tooltip], .recharts-tooltip-wrapper").first().innerText().catch(() => "");
              console.log(JSON.stringify({ slug, theme, tooltip: tip.replace(/\s+/g, " ").slice(0, 160) }));
            }
          }
          const toggle = page.getByRole("button", { name: /view as table/i }).first();
          if (await toggle.count()) {
            await toggle.click();
            await page.waitForTimeout(400);
            const rows = await page.locator("table tbody tr").count();
            const first = await page.locator("table tbody tr").first().innerText().catch(() => "");
            await page.screenshot({ path: `../docs/screenshots/dashboard/${slug}/${theme}-1440-table.png`, fullPage: false });
            console.log(JSON.stringify({ slug, theme, tableRows: rows, firstRow: first.replace(/\s+/g, " ").slice(0, 120) }));
          }
        }
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); }

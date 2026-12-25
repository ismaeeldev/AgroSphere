// DEV-ONLY: batch-5 screenshots. usage: npx tsx scripts/dashboard/dash-shoot-b5.mts <slug ...>  (WIDTHS env, DASH_BASE env)
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const host = new URL(base).hostname;
const auth = process.env.DASH_AUTH ?? "../docs/screenshots/dashboard/.auth.json";
const only = process.argv.slice(2);
const widths = (process.env.WIDTHS ?? "1440,1280,1024,768,390").split(",").map(Number);
const browser = await chromium.launch();
try {
  const seed = await browser.newContext({ storageState: auth });
  const sp = await seed.newPage();
  await sp.goto(base + "/dashboard/case-studies", { timeout: 240000, waitUntil: "load" });
  await sp.waitForSelector('a[href*="/dashboard/case-studies/"][href$="/edit"]', { timeout: 90000 });
  const editHref = (await sp.locator('a[href*="/dashboard/case-studies/"][href$="/edit"]').first().getAttribute("href"))!;
  await seed.close();
  const PAGES: Record<string, { path: string; anon?: boolean }> = {
    "case-study-edit": { path: editHref },
    "dash-login": { path: "/dashboard/login", anon: true },
    "dash-accept-invite": { path: "/dashboard/accept-invite", anon: true },
    "dash-403": { path: "/dashboard/403", anon: true },
    "dash-mfa-required": { path: "/dashboard/mfa-required" },
    staff: { path: "/dashboard/staff" },
    audit: { path: "/dashboard/audit" },
  };
  for (const [slug, p] of Object.entries(PAGES)) {
    if (!only.includes(slug)) continue;
    const dir = `../docs/screenshots/dashboard/${slug.replace(/^dash-/, "")}-b5`;
    mkdirSync(dir, { recursive: true });
    for (const theme of ["light", "dark"]) {
      const ctx = await browser.newContext(p.anon ? {} : { storageState: auth });
      await ctx.addCookies([{ name: "dash-theme", value: theme, domain: host, path: "/" }]);
      const page = await ctx.newPage();
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const w of widths) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(base + p.path, { timeout: 240000, waitUntil: "load" });
        await page.waitForFunction(() => !document.querySelector('main .animate-pulse, main [data-slot=skeleton], main [aria-busy=true]'), null, { timeout: 90000 }).catch(() => console.log("still loading"));
        await page.waitForTimeout(1200);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        await page.screenshot({ path: `${dir}/${theme}-${w}.png`, fullPage: true });
        console.log(slug, theme, w, page.url().replace(base, ""), overflow ? "H-OVERFLOW" : "ok");
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); }

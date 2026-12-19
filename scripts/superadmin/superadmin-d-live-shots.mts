// DEV-ONLY screenshot + a11y loop for every Super Admin page: 5 widths x 2 themes.
// usage: SA_CREDS=<path> npx tsx scripts/superadmin/superadmin-d-live-shots.mts [slug ...] [--quick]
// Output: ../docs/screenshots/superadmin/<page>-<theme>-<width>.png. One Chromium at a time (browserlock). NOT run yet.
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { BASE, login, log, withBrowserLock } from "./superadmin-d-live-lib.mts";

const PAGES: Record<string, string> = {
  overview: "/super-admin", tenants: "/super-admin/tenants", "tenants-new": "/super-admin/tenants/new", analytics: "/super-admin/analytics",
  support: "/super-admin/support", moderation: "/super-admin/moderation", observability: "/super-admin/observability", billing: "/super-admin/billing",
  audit: "/super-admin/audit", settings: "/super-admin/settings", "settings-staff": "/super-admin/settings/staff",
  "settings-announcements": "/super-admin/settings/announcements", "settings-seeds": "/super-admin/settings/seeds",
  "settings-marketing": "/super-admin/settings/marketing", "settings-legal": "/super-admin/settings/marketing/legal",
  "settings-features": "/super-admin/settings/features", "settings-billing": "/super-admin/settings/billing", system: "/super-admin/system", "settings-system-health": "/super-admin/settings/system-health", "settings-legal-acceptance": "/super-admin/settings/legal-acceptance", "not-found": "/super-admin/does-not-exist",
};
const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const onlyTheme = args.find((a) => a.startsWith("--theme="))?.slice(8);
const widths = args.includes("--quick") ? [1440, 390] : [1440, 1280, 1024, 768, 390];
const axeSrc = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const out = "../docs/screenshots/superadmin";
mkdirSync(out, { recursive: true });

type Axe = { axe: { run: () => Promise<{ violations: { id: string; nodes: { target: unknown[] }[] }[] }> } };

await withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    for (const theme of ["light", "dark"] as const) {
      if (onlyTheme && theme !== onlyTheme) continue;
      const ctx = await browser.newContext({ reducedMotion: "reduce", bypassCSP: true });
      await ctx.addCookies([{ name: "dash-theme", value: theme, domain: new URL(BASE).hostname, path: "/" }]);
      await ctx.addInitScript(() => {
        (window as unknown as { __cls: number }).__cls = 0;
        new PerformanceObserver((l) => {
          for (const e of l.getEntries() as unknown as { hadRecentInput: boolean; value: number }[]) if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
        }).observe({ type: "layout-shift", buffered: true });
      });
      let page = await ctx.newPage();
      await login(page);
      // Detail pages: discover the first real tenant / ticket link (read-only; never the demo tenant by name).
      const pages: Record<string, string> = { ...PAGES };
      await page.goto(BASE + "/super-admin/tenants", { waitUntil: "load" });
      const tHref = await page.locator("a[href^=\"/super-admin/tenants/\"]:not([href$=\"/new\"])").evaluateAll((els) => (els as HTMLAnchorElement[]).map((e) => e.getAttribute("href") as string).find((h) => !/demo/i.test(h) && h.split("/").length === 4) ?? null).catch(() => null);
      if (tHref) pages["tenant-detail"] = tHref;
      await page.goto(BASE + "/super-admin/support", { waitUntil: "load" });
      const sHref = await page.locator("a[href^=\"/super-admin/support/\"]").first().getAttribute("href").catch(() => null);
      if (sHref) pages["support-ticket"] = sHref;
      for (const [slug, path] of Object.entries(pages)) {
        if (only.length && !only.includes(slug)) continue;
        for (const w of widths) {
         try {
          await page.setViewportSize({ width: w, height: 900 });
          let res = await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 }).catch(() => null);
          if (!res) { await page.waitForTimeout(3000); res = await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 }).catch(() => null); }
          await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(1500);
          const m = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > innerWidth + 1, cls: (window as unknown as { __cls: number }).__cls, dark: document.documentElement.classList.contains("dark") }));
          await page.addScriptTag({ content: axeSrc }).catch(() => {});
          const axe = await page.evaluate(async () => {
            try { return (await (window as unknown as Axe).axe.run()).violations.map((v) => `${v.id}x${v.nodes.length}@${String(v.nodes[0]?.target?.[0] ?? "").slice(0, 60)}`); } catch (e) { return ["axe-error " + String(e)]; }
          });
          // The console scrolls inside <main> (h-screen shell): unclamp it so fullPage captures the whole page without a huge viewport (huge viewports crashed Chromium).
          await page.addStyleTag({ content: ".h-screen{height:auto!important;overflow:visible!important}.h-screen main,.h-screen>div{overflow:visible!important;min-width:0!important;max-width:100vw!important}" });
          await page.screenshot({ path: `${out}/${slug}-${theme}-${w}.png`, fullPage: true });
          log({ slug, theme, w, status: res?.status() ?? 0, themeApplied: m.dark === (theme === "dark"), overflow: m.overflow, cls: +m.cls.toFixed(4), axe });
         } catch (e) { log({ slug, theme, w, error: String(e).slice(0, 160) }); if (page.isClosed() || /crash/i.test(String(e))) { await page.close().catch(() => {}); page = await ctx.newPage(); } }
        }
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
});

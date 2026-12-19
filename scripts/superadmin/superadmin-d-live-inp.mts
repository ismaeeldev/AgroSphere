// DEV-ONLY: one INP-style measurement per key page using a real interaction. Per interaction: Event Timing duration (resolution 8ms)
// and a click/keypress -> next-paint proxy (double rAF). usage: SA_CREDS=<path> npx tsx scripts/superadmin/superadmin-d-live-inp.mts
import { chromium, type Page } from "playwright";
import { BASE, login, log, withBrowserLock } from "./superadmin-d-live-lib.mts";

const settle = async (p: Page) => { await p.waitForLoadState("load").catch(() => {}); await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(800); };
const paint = (p: Page) => p.evaluate(() => new Promise<number>((res) => { const t = performance.now(); requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now() - t))); }));

await withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext();
    await ctx.addInitScript("window.__name = window.__name || ((f) => f); window.__inp=[]; new PerformanceObserver((l)=>{for(const e of l.getEntries()) if(e.interactionId) window.__inp.push(Math.round(e.duration))}).observe({type:'event',durationThreshold:16,buffered:true});");
    const page = await ctx.newPage(); page.setDefaultTimeout(120000);
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const plan: { slug: string; path: string; act: (p: Page) => Promise<number> }[] = [
      { slug: "overview", path: "/super-admin", act: async (p) => { await p.locator('[data-testid="theme-switch"]').click(); const a = await paint(p); await p.keyboard.press("Escape"); return a; } },
      { slug: "tenants", path: "/super-admin/tenants", act: async (p) => { const i = p.locator("#tenant-search"); await i.click(); await i.pressSequentially("demo", { delay: 30 }); return paint(p); } },
      { slug: "audit", path: "/super-admin/audit", act: async (p) => { const i = p.locator("#paudit-search"); await i.click(); await i.pressSequentially("tenant", { delay: 30 }); return paint(p); } },
      { slug: "support", path: "/super-admin/support", act: async (p) => { await p.locator('button[aria-label^="Notifications"]').first().click(); const a = await paint(p); await p.keyboard.press("Escape"); return a; } },
      { slug: "tenant-detail", path: "", act: async (p) => { await p.getByRole("button", { name: "Edit Details" }).first().click(); return paint(p); } },
    ];
    await page.goto(BASE + "/super-admin/tenants", { waitUntil: "load" }); await settle(page);
    const href = await page.locator('a[href^="/super-admin/tenants/"]:not([href$="/new"])').evaluateAll((els) => (els as HTMLAnchorElement[]).map((e) => e.getAttribute("href") as string).find((h) => !/demo/i.test(h) && h.split("/").length === 4) ?? null);
    for (const t of plan) {
      const path = t.path || href;
      if (!path) { log({ slug: t.slug, skipped: "no tenant link" }); continue; }
      await page.goto(BASE + path, { waitUntil: "load" }); await settle(page);
      const proxy = await t.act(page);
      await page.waitForTimeout(500);
      const ev = await page.evaluate(() => (window as unknown as { __inp: number[] }).__inp);
      log({ slug: t.slug, nextPaintProxyMs: Math.round(proxy), eventTimingMs: ev, inpMs: ev.length ? Math.max(...ev) : "all interactions < 16ms" });
    }
    await ctx.close();
  } finally {
    await browser.close();
  }
});
process.exit(0);

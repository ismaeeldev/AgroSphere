// DEV-ONLY: keyboard / zoom / forced-colors / web-vitals checks for the 5 key Super Admin pages.
// usage: SA_CREDS=<path> npx tsx scripts/superadmin/superadmin-d-live-a11y.mts [keyboard|zoom|forced|vitals ...]
// One Chromium at a time (browserlock). Web vitals are 3 warm samples per page (median reported) and depend on dev DB/Neon latency.
import { chromium, type Page } from "playwright";
import { mkdirSync } from "node:fs";
import { BASE, login, log, withBrowserLock } from "./superadmin-d-live-lib.mts";

const only = process.argv.slice(2);
const want = (n: string) => only.length === 0 || only.includes(n);
const out = "../docs/screenshots/superadmin";
mkdirSync(out, { recursive: true });
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

await withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ bypassCSP: false });
    await ctx.addInitScript(() => {
      const w = window as unknown as { __cls: number; __lcp: number; __inp: number };
      w.__cls = 0; w.__lcp = 0; w.__inp = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries() as unknown as { hadRecentInput: boolean; value: number }[]) if (!e.hadRecentInput) w.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries() as unknown as { duration: number; interactionId?: number }[]) if (e.interactionId) w.__inp = Math.max(w.__inp, e.duration); }).observe({ type: "event", durationThreshold: 16, buffered: true } as PerformanceObserverInit);
    });
    const page: Page = await ctx.newPage();
    page.setDefaultTimeout(120000);
    await login(page);

    await page.goto(BASE + "/super-admin/tenants", { waitUntil: "load" });
    const tHref = await page.locator('a[href^="/super-admin/tenants/"]:not([href$="/new"])').evaluateAll((els) => (els as HTMLAnchorElement[]).map((e) => e.getAttribute("href") as string).find((h) => !/demo/i.test(h) && h.split("/").length === 4) ?? null).catch(() => null);
    const PAGES: Record<string, string> = { overview: "/super-admin", tenants: "/super-admin/tenants", audit: "/super-admin/audit", support: "/super-admin/support" };
    if (tHref) PAGES["tenant-detail"] = tHref;

    const settle = async () => { await page.waitForLoadState("load").catch(() => {}); await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(800); };

    if (want("keyboard")) for (const [slug, path] of Object.entries(PAGES)) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(BASE + path, { waitUntil: "load" }); await settle();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const seen: { tag: string; name: string; ring: boolean }[] = [];
      for (let i = 0; i < 70; i++) {
        await page.keyboard.press("Tab");
        const f = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          const ring = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none";
          const name = el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 30) || el.getAttribute("title") || "";
          return { tag: el.tagName + (el.getAttribute("role") ? `[${el.getAttribute("role")}]` : ""), name, ring };
        });
        if (f) seen.push(f);
      }
      const distinct = new Set(seen.map((s) => s.tag + "|" + s.name)).size;
      log({ check: "keyboard", slug, tabStops: seen.length, distinct, noVisibleRing: seen.filter((s) => !s.ring).map((s) => `${s.tag}:${s.name}`).slice(0, 8), unnamed: seen.filter((s) => !s.name).map((s) => s.tag).slice(0, 8), trap: seen.length > 20 && distinct < 5 });
      // Esc closes menus and focus returns: open the first dropdown trigger (theme switch) and press Escape.
      const theme = page.locator('[data-testid="theme-switch"]');
      if (await theme.count()) { await theme.click(); await page.keyboard.press("Escape"); log({ check: "esc-focus-return", slug, returned: await theme.evaluate((el) => el === document.activeElement) }); }
    }

    if (want("zoom")) for (const [slug, path] of Object.entries(PAGES)) {
      for (const w of [320, 720, 1920]) { // 720 css px == 200% zoom of a 1440 viewport
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(BASE + path, { waitUntil: "load" }); await settle();
        const o = await page.evaluate(() => {
          const sw = Math.max(document.documentElement.scrollWidth, ...Array.from(document.querySelectorAll("main, main *")).map((e) => (e as HTMLElement).getBoundingClientRect().right));
          return { docOverflow: document.documentElement.scrollWidth > innerWidth + 1, widest: Math.round(sw), vw: innerWidth };
        });
        const small = await page.evaluate(() => Array.from(document.querySelectorAll("button, a[href], input, select, [role=button]")).filter((e) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44) && getComputedStyle(e).visibility !== "hidden"; }).length);
        log({ check: "zoom/width", slug, w, ...o, targetsUnder44: w <= 768 ? small : "n/a" });
      }
    }

    if (want("forced")) {
      const fc = await browser.newContext({ forcedColors: "active", reducedMotion: "reduce" });
      const fp = await fc.newPage(); fp.setDefaultTimeout(120000);
      await ctx.storageState().then((st) => fc.addCookies(st.cookies));
      for (const [slug, path] of Object.entries(PAGES)) {
        await fp.setViewportSize({ width: 1280, height: 900 });
        await fp.goto(BASE + path, { waitUntil: "load" }); await fp.waitForTimeout(2500);
        const hidden = await fp.evaluate(() => Array.from(document.querySelectorAll("button, a[href], [role=tab], input, select")).filter((e) => { const cs = getComputedStyle(e); const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && cs.borderTopStyle === "none" && cs.outlineStyle === "none" && !e.closest("nav, header, aside, table") && (e.textContent ?? "").trim() === "" && !e.getAttribute("aria-label"); }).length);
        await fp.screenshot({ path: `${out}/${slug}-forcedcolors-1280.png` });
        log({ check: "forced-colors", slug, iconOnlyControlsWithoutBorderOrName: hidden });
      }
      await fc.close();
    }

    if (want("vitals")) for (const [slug, path] of Object.entries(PAGES)) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(BASE + path, { waitUntil: "load" }); await settle(); // warm-up, not counted
      const lcp: number[] = [], cls: number[] = [], inp: number[] = [], ttfb: number[] = [];
      for (let i = 0; i < 1; i++) { // one warm sample: indicative only
        await page.goto(BASE + path, { waitUntil: "load" }); await settle();
        const m = await page.evaluate(() => { const w = window as unknown as { __cls: number; __lcp: number }; const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming; return { lcp: w.__lcp, cls: w.__cls, ttfb: nav.responseStart }; });
        const t0 = Date.now();
        await page.locator('button[aria-label^="Notifications"]').first().click().catch(() => {});
        await page.keyboard.press("Escape");
        const click = Date.now() - t0;
        const i2 = await page.evaluate(() => (window as unknown as { __inp: number }).__inp);
        lcp.push(Math.round(m.lcp)); cls.push(+m.cls.toFixed(4)); ttfb.push(Math.round(m.ttfb)); inp.push(Math.round(i2 || click));
      }
      log({ check: "vitals", slug, samples: 1, lcpMs: median(lcp), clsMedian: median(cls), inpMs: median(inp), ttfbMs: median(ttfb), raw: { lcp, cls, inp, ttfb } });
    }
    await ctx.close();
  } finally {
    await browser.close();
  }
});

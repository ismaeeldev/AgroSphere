// Storefront shell probe: screenshots of `/` at 6 widths, mega menu / search / drawer interactions with CLS, plus LCP + long tasks (4x CPU),
// INP-ish interaction latency, JS-disabled hero. Usage: node scripts/storefront/storefront-shell-probe.cjs http://sfdark.localhost:3300 sfdark [--shots-only]
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const path = require("path");
const BASE = process.argv[2];
const TAG = process.argv[3] || "tenant";
const OUT = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
fs.mkdirSync(OUT, { recursive: true });
const INIT = `(() => { window.__cls = 0; window.__lt = []; window.__lcp = null;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((l) => { const e = l.getEntries().at(-1); window.__lcp = { t: Math.round(e.startTime), el: e.element ? e.element.tagName + '.' + String(e.element.className).slice(0, 40) : '?' }; }).observe({ type: 'largest-contentful-paint', buffered: true }); })();`;
const cls = (p) => p.evaluate(() => window.__cls);

(async () => {
  const res = { tag: TAG, shots: [], interactions: [] };
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    for (const w of [1440, 1280, 1024, 768, 390, 320]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 800 : 900 } });
      await ctx.addInitScript(INIT);
      const page = await ctx.newPage();
      await page.goto(BASE + "/", { waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(1200);
      const f = `home-${w}-${TAG}.png`;
      await page.screenshot({ path: path.join(OUT, f) });
      await page.screenshot({ path: path.join(OUT, `home-full-${w}-${TAG}.png`), fullPage: true });
      res.shots.push(f);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const before = await cls(page);
      // scroll: navbar capsule
      await page.evaluate(() => window.scrollTo(0, 600)); await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(OUT, `home-scrolled-${w}-${TAG}.png`) });
      await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(500);
      const row = { w, overflowPx: overflow, scrollCls: +(await cls(page) - before).toFixed(5) };
      // interactions
      const t0 = await cls(page);
      const open = async (sel, name) => {
        const el = page.locator(sel).locator('visible=true').first();
        if (!(await el.isVisible().catch(() => false))) return;
        const s = Date.now();
        await el.click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(700);
        if (name === "cart") await page.screenshot({ path: path.join(OUT, `drawer-${w}-${TAG}.png`) });
        if (name === "search") { await page.keyboard.type("neem", { delay: 40 }); await page.waitForTimeout(900); await page.screenshot({ path: path.join(OUT, `search-${w}-${TAG}.png`) }); }
        await page.keyboard.press("Escape"); await page.waitForTimeout(400);
        row[name + "Ms"] = Date.now() - s;
      };
      await open('button[aria-label^="Cart"]', "cart");
      await open('button[aria-label="Search products"], button[aria-haspopup="dialog"][aria-label="Search products"]', "search");
      if (w >= 1280) {
        await page.locator('nav[aria-label="Main"] a[href="/products"]').first().hover().catch(() => {});
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT, `mega-${w}-${TAG}.png`), clip: { x: 0, y: 0, width: w, height: 420 } });
        row.megaVisible = await page.locator('[aria-label="Product categories"]:not([hidden])').count();
        await page.mouse.move(10, 600);
      }
      row.interactionCls = +(await cls(page) - t0).toFixed(5);
      res.interactions.push(row);
      await ctx.close();
    }
    // JS-disabled hero
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, javaScriptEnabled: false });
    const p2 = await c2.newPage();
    await p2.goto(BASE + "/", { waitUntil: "load" });
    await p2.screenshot({ path: path.join(OUT, `home-nojs-1280-${TAG}.png`) });
    res.noJsH1 = await p2.locator("h1").first().isVisible();
    res.noJsH1Opacity = await p2.locator("h1").first().evaluate((e) => getComputedStyle(e.parentElement).opacity).catch(() => "?");
    await c2.close();
    // 4x CPU throttle: LCP + long tasks + anchor jump + INP-ish
    for (const [w, route] of [[1280, "/"], [390, "/"], [1280, "/products"], [390, "/products"]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
      await ctx.addInitScript(INIT);
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await page.goto(BASE + route, { waitUntil: "load", timeout: 90000 });
      await page.waitForTimeout(2500);
      const perf = await page.evaluate(() => ({ lcp: window.__lcp, longTasks: window.__lt, cls: window.__cls }));
      // scroll fps
      const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const s = performance.now(); const step = () => { n++; window.scrollBy(0, 40); if (performance.now() - s < 1500) requestAnimationFrame(step); else r(Math.round(n / ((performance.now() - s) / 1000))); }; requestAnimationFrame(step); }));
      await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
      // anchor jump
      const a = page.locator('a[href="#categories"]').first();
      let anchor = "n/a";
      if (await a.isVisible().catch(() => false)) { await a.click(); await page.waitForTimeout(1200); anchor = await page.evaluate(() => { const e = document.getElementById("categories"); return e ? Math.round(e.getBoundingClientRect().top) : "no #categories"; }); }
      // INP-ish: click latency of search trigger
      const inp = await page.evaluate(() => new Promise((r) => { const b = document.querySelector('button[aria-label="Search products"]'); if (!b) return r(null); const s = performance.now(); b.addEventListener("click", () => requestAnimationFrame(() => requestAnimationFrame(() => r(Math.round(performance.now() - s)))), { once: true }); b.click(); }));
      res["throttled" + route + "@" + w] = { ...perf, scrollFps: fps, anchorTopPx: anchor, searchClickToPaintMs: inp };
      await ctx.close();
    }
    await browser.close();
  });
  fs.writeFileSync(path.join(OUT, `probe-${TAG}.json`), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
})();

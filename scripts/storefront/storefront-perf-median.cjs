// LCP / long tasks / CLS under 4x CPU throttle, 3 repeats per route x width, medians. Usage:
//   node scripts/storefront/storefront-perf-median.cjs http://sfdark.localhost:3300 sfdark [--font-delay 4000]
// --font-delay N delays every .woff2 response by N ms (cold-font simulation: proves/disproves a font-swap layout shift).
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const path = require("path");
const BASE = process.argv[2];
const TAG = process.argv[3] || "tenant";
const di = process.argv.indexOf("--font-delay");
const FONT_DELAY = di > 0 ? Number(process.argv[di + 1]) : 0;
const INIT = `(() => { window.__cls = 0; window.__lt = []; window.__lcp = null; window.__sh = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__sh.push({ v: +e.value.toFixed(4), t: Math.round(e.startTime), src: (e.sources || []).map((s) => (s.node ? s.node.nodeName + '.' + String(s.node.className || '').slice(0, 30) : '?') + ' h' + Math.round(s.previousRect.height) + '>' + Math.round(s.currentRect.height)) }); } }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((l) => { const e = l.getEntries().at(-1); window.__lcp = Math.round(e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); })();`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
(async () => {
  const out = [];
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    for (const [route, w] of [["/", 1280], ["/", 390], ["/products", 1280], ["/products", 390]]) {
      const runs = [];
      for (let i = 0; i < 3; i++) {
        const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
        await ctx.addInitScript(INIT);
        if (FONT_DELAY) await ctx.route("**/*.woff2", async (r) => { await new Promise((ok) => setTimeout(ok, FONT_DELAY)); r.continue(); });
        const page = await ctx.newPage();
        const cdp = await ctx.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await page.goto(BASE + route, { waitUntil: "load", timeout: 120000 });
        await page.waitForTimeout(FONT_DELAY ? FONT_DELAY + 2500 : 3000);
        const r = await page.evaluate(() => ({ lcp: window.__lcp, lt: window.__lt, cls: window.__cls, sh: window.__sh }));
        runs.push({ lcp: r.lcp, longMax: Math.max(0, ...r.lt), longCount: r.lt.length, longSum: r.lt.reduce((a, b) => a + b, 0), cls: +r.cls.toFixed(5), shifts: r.sh });
        await ctx.close();
      }
      const row = { route, w, runs: runs.map((r) => ({ lcp: r.lcp, longMax: r.longMax, cls: r.cls })), median: { lcp: median(runs.map((r) => r.lcp)), longMax: median(runs.map((r) => r.longMax)), longCount: median(runs.map((r) => r.longCount)), cls: median(runs.map((r) => r.cls)) }, shifts: runs.flatMap((r) => r.shifts).slice(0, 3) };
      out.push(row);
      console.log(JSON.stringify(row));
    }
    await browser.close();
  });
  fs.writeFileSync(path.join(__dirname, "..", "..", "..", "docs", "storefront-shots", `perf-median-${TAG}${FONT_DELAY ? "-fontdelay" : ""}.json`), JSON.stringify(out, null, 1));
})();

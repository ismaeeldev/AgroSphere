// Web Vitals per page: LCP, CLS, TBT(approx), INP (real click/key interactions via Event Timing), cold vs warm, desktop + mobile.
// Usage: node scripts/marketing/marketing-vitals.cjs [--out file.json]
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const BASE = "http://localhost:3300";
const PAGES = ["/", "/features", "/pricing", "/about", "/contact", "/get-started", "/faq", "/changelog", "/security", "/status", "/privacy", "/terms", "/dpa", "/demo", "/integrations"];
const PROFILES = [{ name: "desktop", viewport: { width: 1440, height: 900 }, cpu: 1 }, { name: "mobile", viewport: { width: 390, height: 800 }, cpu: 4, touch: true }];
const INIT = `window.__v={lcp:0,cls:0,tbt:0,inp:0};
new PerformanceObserver(l=>{for(const e of l.getEntries())__v.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)__v.cls+=e.value}).observe({type:'layout-shift',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.duration>50)__v.tbt+=e.duration-50}).observe({type:'longtask',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.interactionId&&e.duration>__v.inp)__v.inp=e.duration}).observe({type:'event',durationThreshold:16,buffered:true});`;
(async () => {
  const rows = [];
  await withBrowserLock(async () => {
    const b = await chromium.launch();
    for (const pr of PROFILES) {
      for (const run of ["cold", "warm"]) {
        const ctx = await b.newContext({ viewport: pr.viewport, hasTouch: !!pr.touch, isMobile: !!pr.touch });
        await ctx.addInitScript(INIT);
        for (const path of PAGES) {
          const p = await ctx.newPage();
          const cdp = await ctx.newCDPSession(p);
          if (pr.cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: pr.cpu });
          try {
            await p.goto(BASE + path, { waitUntil: "load", timeout: 60000 });
            await p.waitForTimeout(1500);
            // real interactions: click first visible button/summary/tab-ish control that is not a link, then keyboard Tab
            const sel = 'main button:not([disabled]), summary, [role=tab]';
            const n = Math.min(await p.locator(sel).count(), 4);
            for (let i = 0; i < n; i++) { const el = p.locator(sel).nth(i); if (await el.isVisible().catch(() => false)) { await el.click({ timeout: 1500 }).catch(() => {}); await p.waitForTimeout(250); } }
            await p.keyboard.press("Tab"); await p.keyboard.press("Tab"); await p.waitForTimeout(300);
            const h = await p.evaluate(() => document.documentElement.scrollHeight);
            for (let y = 0; y < h; y += 400) { await p.evaluate((v) => scrollTo(0, v), y); await p.waitForTimeout(60); }
            await p.waitForTimeout(500);
            const v = await p.evaluate(() => window.__v);
            rows.push({ profile: pr.name, run, path, lcp: Math.round(v.lcp), cls: +v.cls.toFixed(4), tbt: Math.round(v.tbt), inp: Math.round(v.inp) });
            console.log(pr.name, run, path, "LCP", Math.round(v.lcp), "CLS", v.cls.toFixed(4), "TBT", Math.round(v.tbt), "INP", Math.round(v.inp));
          } catch (e) { console.log("ERR", pr.name, run, path, String(e).slice(0, 80)); }
          await p.close();
        }
        await ctx.close();
      }
    }
    await b.close();
  });
  fs.writeFileSync(process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "vitals.json", JSON.stringify(rows, null, 1));
})();

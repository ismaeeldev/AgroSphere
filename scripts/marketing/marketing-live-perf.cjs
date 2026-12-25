// Live perf + layout probes for the marketing site (prod server :3300). Usage: node scripts/marketing/marketing-live-perf.cjs [perf|overflow|misc] [--out f.json]
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const BASE = "http://localhost:3300";
const mode = process.argv[2] || "perf";
const oi = process.argv.indexOf("--out");
const PAGES = ["/", "/features", "/pricing", "/about", "/contact", "/get-started", "/faq", "/changelog", "/security", "/status", "/privacy", "/terms", "/dpa"];
const INIT = `window.__p={lt:[],lcp:0,inp:0};
new PerformanceObserver(l=>{for(const e of l.getEntries())window.__p.lt.push([Math.round(e.startTime),Math.round(e.duration)])}).observe({type:'longtask',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())window.__p.lcp=Math.round(e.startTime)}).observe({type:'largest-contentful-paint',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())window.__p.inp=Math.max(window.__p.inp,Math.round(e.duration))}).observe({type:'event',durationThreshold:16,buffered:true});`;
(async () => {
  const out = {};
  await withBrowserLock(async () => {
    const b = await chromium.launch();
    if (mode === "perf") {
      const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      await ctx.addInitScript(INIT);
      for (const path of ["/", "/pricing", "/features", "/contact"]) {
        const page = await ctx.newPage();
        const cdp = await ctx.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        console.log("goto", path); await page.goto(BASE + path, { waitUntil: "load", timeout: 90000 });
        await page.waitForTimeout(1500);
        const h = await page.evaluate(() => document.documentElement.scrollHeight);
        const mark = await page.evaluate(() => window.__p.lt.length);
        for (let y = 0; y < h; y += 300) { await page.mouse.wheel(0, 300); await page.waitForTimeout(60); }
        const scrollLt = await page.evaluate((m) => window.__p.lt.slice(m), mark);
        await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
        const btn = page.locator('button[aria-label*="menu" i], a[href="/get-started"]').first();
        await btn.click({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(500);
        const p = await page.evaluate(() => window.__p);
        const tbt = p.lt.reduce((a, [, d]) => a + Math.max(0, d - 50), 0);
        out[path] = { lcp: p.lcp, inp: p.inp, tbt, longtasks: p.lt.length, maxLong: Math.max(0, ...p.lt.map((x) => x[1])), scrollLongTasks: scrollLt.filter((x) => x[1] > 50) };
        console.log(path, JSON.stringify(out[path]));
        await page.close();
      }
    } else if (mode === "overflow") {
      for (const w of [320, 390, 768]) {
        const ctx = await b.newContext({ viewport: { width: w, height: 800 } });
        for (const path of PAGES) {
          const page = await ctx.newPage();
          console.log("goto", path); await page.goto(BASE + path, { waitUntil: "load", timeout: 90000 });
          await page.waitForTimeout(600);
          const h = await page.evaluate(() => document.documentElement.scrollHeight);
          for (let y = 0; y < h; y += 500) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await page.waitForTimeout(40); }
          const r = await page.evaluate(() => {
            const de = document.documentElement; const over = [];
            if (de.scrollWidth > de.clientWidth) for (const el of document.querySelectorAll("body *")) { const rc = el.getBoundingClientRect(); if (rc.right > de.clientWidth + 1 && rc.width > 0) { over.push(el.tagName + "." + String(el.className).slice(0, 40)); if (over.length > 3) break; } }
            return { sw: de.scrollWidth, cw: de.clientWidth, over };
          });
          const bad = r.sw > r.cw;
          out[w + path] = r; console.log((bad ? "!! " : "ok ") + w + " " + path + " " + (bad ? JSON.stringify(r) : ""));
          await page.close();
        }
        await ctx.close();
      }
    } else {
      const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await page.goto(BASE + "/pricing", { waitUntil: "load" }); await page.waitForTimeout(800);
      const ids = await page.evaluate(() => [...document.querySelectorAll("main [id]")].map((e) => e.id).slice(0, 8));
      out.ids = ids;
      const spp = await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop + " " + getComputedStyle(document.documentElement).scrollBehavior + " gutter=" + getComputedStyle(document.documentElement).scrollbarGutter);
      out.mkRoot = spp;
      for (const id of ids.slice(0, 3)) {
        await page.evaluate((i) => { location.hash = "#" + i; }, id); await page.waitForTimeout(1200);
        out["hash#" + id] = await page.evaluate((i) => Math.round(document.getElementById(i).getBoundingClientRect().top), id);
      }
      await page.goto(BASE + "/login", { waitUntil: "load" }).catch(() => {});
      out.nonMarketing = await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter + " / " + getComputedStyle(document.documentElement).scrollPaddingTop);
      await page.goto(BASE + "/", { waitUntil: "load" }); await page.waitForTimeout(800);
      const m = page.locator(".mk-marquee-wrap").first();
      if (await m.count()) { await m.scrollIntoViewIfNeeded(); await m.hover(); await page.waitForTimeout(200); out.marqueeHoverState = await page.evaluate(() => getComputedStyle(document.querySelector(".mk-marquee")).animationPlayState); } else out.marqueeHoverState = "no marquee on /";
      console.log(JSON.stringify(out, null, 1));
    }
    await b.close();
  });
  if (oi > 0) fs.writeFileSync(process.argv[oi + 1], JSON.stringify(out, null, 1));
})();

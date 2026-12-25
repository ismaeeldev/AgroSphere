// Repeats a cold load of one page and prints layout-shift entries with rects. Usage: node scripts/marketing/marketing-load-shift-loop.cjs /pricing 1440 10
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const [path = "/pricing", w = "1440", n = "10"] = process.argv.slice(2);
const INIT = `window.__ls=[];new PerformanceObserver(l=>{for(const e of l.getEntries()){if(e.hadRecentInput)continue;window.__ls.push({v:+e.value.toFixed(4),t:Math.round(e.startTime),s:(e.sources||[]).slice(0,4).map(s=>({n:s.node&&(s.node.nodeName+'.'+String(s.node.className||'').slice(0,50)),p:[s.previousRect.x,s.previousRect.y,s.previousRect.width,s.previousRect.height].map(Math.round),c:[s.currentRect.x,s.currentRect.y,s.currentRect.width,s.currentRect.height].map(Math.round)}))})}}).observe({type:'layout-shift',buffered:true});`;
(async () => {
  await withBrowserLock(async () => {
    const b = await chromium.launch();
    for (let i = 0; i < Number(n); i++) {
      const ctx = await b.newContext({ viewport: { width: Number(w), height: 900 } });
      await ctx.addInitScript(INIT);
      const page = await ctx.newPage();
      if (process.env.DELAY_FONT) await page.route(/fraunces.*woff2/, async (r) => { await new Promise((x) => setTimeout(x, Number(process.env.DELAY_FONT))); r.continue(); });
      await page.goto("http://localhost:3300" + path, { waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(3500);
      const ls = await page.evaluate(() => window.__ls);
      const tot = ls.reduce((a, x) => a + x.v, 0);
      console.log(i, tot.toFixed(4), tot > 0.001 ? JSON.stringify(ls) : "");
      await ctx.close();
    }
    await b.close();
  });
})();

const { chromium } = require("playwright"); const { withBrowserLock } = require("../dev/browserlock.cjs");
(async () => { await withBrowserLock(async () => { const b = await chromium.launch();
  for (const w of [320, 390]) { const c = await b.newContext({ viewport: { width: w, height: 800 }, hasTouch: true }); await c.addInitScript(`window.__e=[];new PerformanceObserver(l=>{for(const e of l.getEntries()){if(e.hadRecentInput)continue;window.__e.push({v:+e.value.toFixed(5),s:(e.sources||[]).map(s=>(s.node&&(s.node.nodeName+'.'+String(s.node.className||'').slice(0,40)))+' '+[s.previousRect.y,s.previousRect.height,s.currentRect.y,s.currentRect.height].map(Math.round))})}}).observe({type:'layout-shift',buffered:true});`);
    const p = await c.newPage(); await p.goto(process.argv[2] + "/products", { waitUntil: "load" }); await p.waitForTimeout(2500);
    await p.getByRole("button", { name: "Search products" }).first().click(); await p.waitForTimeout(800);
    console.log(w, "after open", JSON.stringify(await p.evaluate(() => window.__e)));
    await p.getByPlaceholder("Search products...").fill("oil neem");
    for (let i = 0; i < 30 && !p.url().includes("q="); i++) await p.waitForTimeout(500);
    await p.waitForTimeout(2500);
    console.log(w, "after search", p.url(), JSON.stringify(await p.evaluate(() => window.__e)));
    await c.close(); }
  await b.close(); }); })();

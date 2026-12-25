const { chromium } = require("playwright"); const { withBrowserLock } = require("../dev/browserlock.cjs");
(async () => { await withBrowserLock(async () => { const b = await chromium.launch();
  for (const w of [1440, 320]) { const c = await b.newContext({ viewport: { width: w, height: 800 } }); await c.addInitScript(`window.__c=0;new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)__c+=e.value}).observe({type:'layout-shift',buffered:true});`);
    const p = await c.newPage(); await p.goto(process.argv[2] + "/products", { waitUntil: "load" }); await p.waitForTimeout(2000);
    const t0 = Date.now(); await p.getByRole("button", { name: "Next page" }).click(); 
    for (let i = 0; i < 40 && !p.url().includes("page=2"); i++) await p.waitForTimeout(500);
    await p.waitForTimeout(1500);
    console.log(w, "url", p.url(), "ms", Date.now() - t0, "cls", await p.evaluate(() => window.__c), "first card", await p.locator("h3").first().innerText());
    await c.close(); }
  await b.close(); }); })();

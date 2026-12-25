// Which element shifts when the chat button is clicked? Usage: node scripts/storefront/storefront-chat-cls.cjs http://sfdark.localhost:3300 /products 320
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const [BASE, ROUTE = "/products", W = "320"] = process.argv.slice(2);
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: Number(W), height: 800 }, hasTouch: Number(W) < 600 });
    await ctx.addInitScript(`window.__s=[];new PerformanceObserver((l)=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__s.push({v:+e.value.toFixed(5),t:Math.round(e.startTime),src:(e.sources||[]).map((s)=>(s.node?s.node.nodeName+'.'+String(s.node.className||'').slice(0,40)+'#'+(s.node.id||''):'?')+' '+JSON.stringify(s.previousRect)+'>'+JSON.stringify(s.currentRect))})}).observe({type:'layout-shift',buffered:true});`);
    const page = await ctx.newPage();
    await page.goto(BASE + ROUTE, { waitUntil: "load", timeout: 90000 });
    await page.waitForTimeout(2500);
    const n0 = (await page.evaluate(() => window.__s)).length;
    const btn = page.locator('button[aria-label^="Open "][aria-label$=" chat"]');
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await page.waitForTimeout(800);
    await btn.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(500);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    console.log(JSON.stringify((await page.evaluate(() => window.__s)).slice(n0), null, 1));
    await browser.close();
  });
})();

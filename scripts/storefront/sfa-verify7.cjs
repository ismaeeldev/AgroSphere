// Agent A re-verification of SF-A-10..13 + 320 residuals + keyboard feedback. One browser. No timing claims.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const B = process.argv[2];
const OUT = "../docs/storefront-shots/";
(async () => {
  await withBrowserLock(async () => {
    const b = await chromium.launch();
    // SF-A-10 focus kept after Enter on Next page
    let ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    let p = await ctx.newPage();
    await p.goto(B + "/products", { waitUntil: "load" }); await p.waitForTimeout(1500);
    await p.getByRole("button", { name: "Next page" }).focus();
    await p.keyboard.press("Enter");
    await p.waitForTimeout(3500);
    console.log("SF-A-10 url", p.url(), "focus:", await p.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName));
    // SF-A-11 target sizes at 768/1024/1440 on catalog
    for (const w of [768, 1024, 1440]) {
      const c = await b.newContext({ viewport: { width: w, height: 900 } }); const q = await c.newPage();
      await q.goto(B + "/products", { waitUntil: "load" }); await q.waitForTimeout(1200);
      const small = await q.evaluate(() => [...document.querySelectorAll("main button, main select, main input:not([type=hidden]), nav[aria-label=Pagination] button, [role=group] button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5) && !e.closest("footer"); }).map((e) => (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 24) + " " + Math.round(e.getBoundingClientRect().width) + "x" + Math.round(e.getBoundingClientRect().height)));
      console.log("SF-A-11", w, JSON.stringify(small.slice(0, 8)));
      await c.close();
    }
    // SF-A-12 chip counts colour contrast ratio
    const cc = await p.evaluate(() => { const e = document.querySelector('[aria-label="Filter by category"] button:not([aria-pressed=true]) span'); if (!e) return null; return getComputedStyle(e).color + " on " + getComputedStyle(e.parentElement).backgroundColor + " class=" + e.className.slice(0, 60); });
    console.log("SF-A-12", cc);
    // SF-A-13 first row eager
    await p.goto(B + "/products", { waitUntil: "load" });
    console.log("SF-A-13", JSON.stringify(await p.evaluate(() => [...document.querySelectorAll("h3")].slice(0, 6).map((h) => { const img = h.closest(".group")?.querySelector("img"); return img ? img.loading + "/" + img.getAttribute("fetchpriority") : "none"; }))));
    await ctx.close();
    // 320 residuals: attribute shifts with element detail
    ctx = await b.newContext({ viewport: { width: 320, height: 800 }, hasTouch: true });
    await ctx.addInitScript(`window.__e=[];new PerformanceObserver(l=>{for(const e of l.getEntries()){if(e.hadRecentInput)continue;window.__e.push({v:+e.value.toFixed(5),s:(e.sources||[]).map(s=>({n:s.node&&(s.node.nodeName+'.'+String(s.node.className||'').slice(0,30)+'|'+(s.node.textContent||'').slice(0,25)),p:[s.previousRect.y,s.previousRect.height,s.currentRect.y,s.currentRect.height].map(Math.round)}))})}}).observe({type:'layout-shift',buffered:true});`);
    p = await ctx.newPage();
    await p.goto(B + "/products", { waitUntil: "load" }); await p.waitForTimeout(2000);
    for (const [name, fn] of [["next", () => p.getByRole("button", { name: "Next page" }).click()], ["search", async () => { await p.getByRole("button", { name: "Search products" }).first().click(); await p.getByPlaceholder("Search products...").fill("oil neem"); }]]) {
      await p.evaluate(() => { window.__e.length = 0; }); await fn().catch((e) => console.log("skip", name, String(e).slice(0, 50))); await p.waitForTimeout(2200);
      console.log("320", name, JSON.stringify(await p.evaluate(() => window.__e)).slice(0, 700));
    }
    await ctx.close();
    // keyboard notInView + add to cart feedback
    ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); p = await ctx.newPage();
    await p.goto(B + "/products", { waitUntil: "load" }); await p.waitForTimeout(1500);
    let notIn = 0, n = 0;
    for (let i = 0; i < 60; i++) { await p.keyboard.press("Tab"); await p.waitForTimeout(250); const r = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }); if (r === null) break; n++; if (!r) notIn++; }
    console.log("keys notInView", notIn, "of", n);
    const href = await p.locator('h3 a[href^="/products/"]').first().getAttribute("href");
    await p.goto(B + href, { waitUntil: "load" }); await p.waitForTimeout(1500);
    const before = await p.getByRole("link", { name: /cart/i }).first().innerText().catch(() => "");
    await p.getByRole("button", { name: /Add to Cart/ }).first().focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(2500);
    console.log("add feedback toast:", JSON.stringify(await p.locator("[data-sonner-toast]").allInnerTexts()), "live:", JSON.stringify(await p.locator("[aria-live]").allInnerTexts()).slice(0, 200), "cartLabelBefore", JSON.stringify(before));
    await ctx.close();
    // after screenshots
    for (const w of [1440, 390]) {
      const c = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 800 } }); const q = await c.newPage();
      await q.goto(B + "/products", { waitUntil: "load" }); await q.waitForTimeout(2000);
      await q.screenshot({ path: `${OUT}after-products-${w}-sfdark.png` });
      const h = await q.locator('h3 a[href^="/products/"]').first().getAttribute("href");
      await q.goto(B + h, { waitUntil: "load" }); await q.waitForTimeout(2000);
      await q.screenshot({ path: `${OUT}after-pdp-${w}-sfdark.png`, fullPage: true });
      await c.close();
    }
    await b.close();
  });
})();

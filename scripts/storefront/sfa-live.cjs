// Agent A live check: catalog interactions CLS + screenshots. Usage: node scripts/storefront/sfa-live.cjs <baseUrl> <tag> [--shots] [--widths 1440,390]
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const BASE = process.argv[2]; const TAG = process.argv[3];
const shots = process.argv.includes("--shots");
const wi = process.argv.indexOf("--widths");
const WIDTHS = wi > 0 ? process.argv[wi + 1].split(",").map(Number) : [1440, 390];
const INIT = `window.__cls=0;window.__e=[];new PerformanceObserver(l=>{for(const e of l.getEntries()){if(e.hadRecentInput)continue;window.__cls+=e.value;window.__e.push([+e.value.toFixed(5),(e.sources||[]).slice(0,2).map(s=>s.node&&(s.node.nodeName+'.'+String(s.node.className||'').slice(0,30)))])}}).observe({type:'layout-shift',buffered:true});`;
const OUT = "../docs/storefront-shots/";
(async () => {
  await withBrowserLock(async () => {
    const b = await chromium.launch();
    for (const w of WIDTHS) {
      const ctx = await b.newContext({ viewport: { width: w, height: w < 600 ? 800 : 900 }, hasTouch: w < 600 });
      await ctx.addInitScript(INIT);
      const p = await ctx.newPage();
      await p.goto(BASE + "/products", { waitUntil: "load" }); await p.waitForTimeout(2000);
      const cls = () => p.evaluate(() => window.__cls);
      const rows = [["load", await cls()]];
      if (shots) await p.screenshot({ path: `${OUT}products-${w}-${TAG}.png`, fullPage: false });
      const step = async (name, fn) => { const a = await cls(); await fn().catch((e) => console.log("  skip", name, String(e).slice(0, 60))); await p.waitForTimeout(1800); rows.push([name, +((await cls()) - a).toFixed(5)]); };
      await step("next", () => p.getByRole("button", { name: "Next page" }).click({ timeout: 3000 }));
      await step("page1", () => p.getByRole("button", { name: "Page 1" }).click({ timeout: 3000 }));
      await step("prevDisabledNext", () => p.getByRole("button", { name: "Next page" }).click({ timeout: 3000 }));
      await step("prev", () => p.getByRole("button", { name: "Previous page" }).click({ timeout: 3000 }));
      await step("sort", () => p.locator("select").selectOption("price_asc"));
      await step("instock", () => p.getByRole("button", { name: /In stock only/ }).click({ timeout: 3000 }));
      await step("instockOff", () => p.getByRole("button", { name: /In stock only/ }).click({ timeout: 3000 }));
      await step("search", async () => { await p.getByRole("button", { name: "Search products" }).first().click(); await p.getByPlaceholder("Search products...").fill("oil neem"); });
      await step("searchTypo", async () => { await p.getByPlaceholder("Search products...").fill("fungiced"); });
      await step("clearAll", () => p.getByRole("button", { name: "Clear all filters" }).click({ timeout: 3000 }));
      await step("chip", () => p.locator('[aria-label="Filter by category"] button').nth(1).click({ timeout: 3000 }));
      console.log(TAG, w, JSON.stringify(rows), "entries", JSON.stringify(await p.evaluate(() => window.__e.filter((e) => e[0] > 0.0005).slice(0, 6))));
      if (shots) {
        const href = await (async () => { await p.goto(BASE + "/products", { waitUntil: "load" }); return p.locator('a[href^="/products/"]').first().getAttribute("href"); })();
        await p.goto(BASE + href, { waitUntil: "load" }); await p.waitForTimeout(2000);
        await p.screenshot({ path: `${OUT}pdp-${w}-${TAG}.png` });
        await p.screenshot({ path: `${OUT}pdp-full-${w}-${TAG}.png`, fullPage: true });
        console.log(TAG, w, "pdp cls", await cls());
      }
      await ctx.close();
    }
    await b.close();
  });
})();

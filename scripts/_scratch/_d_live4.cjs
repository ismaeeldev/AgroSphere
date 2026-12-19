// Agent D: typing CLS two ways (fill() and real keyboard.type per digit), axe on the dose page, result screenshots.
// node scripts/_scratch/_d_live4.cjs <tenant> <tag>
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const path = require("path");
const axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const tenant = process.argv[2] || "sfdark";
const tag = process.argv[3] || "";
const BASE = `http://${tenant}.localhost:3300`;
const SHOTS = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
const log = (k, v) => console.log(k, "=>", typeof v === "string" ? v : JSON.stringify(v));
// counts ALL shifts, including those the browser exempts after input (hadRecentInput), and tags them
const INIT = `(() => { window.__cls = { all: 0, counted: 0, entries: [] }; new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__cls.all += e.value; if (!e.hadRecentInput) window.__cls.counted += e.value; window.__cls.entries.push({ v: +e.value.toFixed(5), input: e.hadRecentInput, src: (e.sources||[]).slice(0,2).map((s)=>s.node&&s.node.nodeName+"."+String(s.node.className||"").slice(0,28)) }); } }).observe({ type: 'layout-shift', buffered: true }); })();`;
async function setup(page) {
  await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
  const open = async (n) => { await page.waitForTimeout(450); const b = page.locator(`button[aria-controls$="-s${n}-body"]`); if ((await b.getAttribute("aria-expanded")) !== "true") await b.click(); await page.waitForTimeout(250); };
  await page.locator('button[aria-controls$="-s1-body"]').waitFor({ timeout: 90000 });
  await open(1); await page.getByRole("radio", { name: /Tomato/ }).first().click();
  await open(2); await page.getByRole("radio", { name: /MildewMaster/ }).first().click();
  await open(3); await page.getByRole("radio", { name: /^Low/ }).first().click(); await page.waitForTimeout(600);
  await open(4);
}
const snap = (page) => page.evaluate(() => ({ all: window.__cls.all, counted: window.__cls.counted, n: window.__cls.entries.length }));
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    for (const w of [1440, 390]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, ...(w < 500 ? { isMobile: true, hasTouch: true } : {}) });
      await ctx.addInitScript(INIT);
      const page = await ctx.newPage();
      await setup(page);
      const input = page.locator('input[inputmode="decimal"]').first();
      await input.fill("4"); await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(SHOTS, `dose-panel-${w}-${tenant}${tag}.png`) });
      const values = ["1", "12", "12.", "12.5", "125", "1250", "", "3", "30", "300", "3000", "4"];
      let a = await snap(page);
      for (const v of values) { await input.fill(v); await page.waitForTimeout(300); }
      let b = await snap(page);
      log(`w${w} typing via fill() (all=raw, counted=excluding hadRecentInput)`, { all: +(b.all - a.all).toFixed(5), counted: +(b.counted - a.counted).toFixed(5) });
      await input.fill(""); await page.waitForTimeout(300);
      a = await snap(page);
      for (const digits of ["1250", "30", "300", "4"]) { await input.fill(""); await page.waitForTimeout(150); await input.focus(); for (const ch of digits) { await page.keyboard.type(ch); await page.waitForTimeout(250); } await page.waitForTimeout(300); }
      b = await snap(page);
      log(`w${w} typing via keyboard.type per digit`, { all: +(b.all - a.all).toFixed(5), counted: +(b.counted - a.counted).toFixed(5) });
      log(`w${w} last entries`, await page.evaluate(() => window.__cls.entries.slice(-4)));
      if (w === 1440) {
        await page.evaluate(axeSrc);
        const r = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } })).violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0].target.join(" ").slice(0, 80) })));
        log("axe with result", r.length ? r : "0 violations");
      } else {
        const peek = page.locator('button[aria-controls$="-sheet"]');
        await input.fill("4"); await page.waitForTimeout(400);
        await peek.click(); await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(SHOTS, `dose-panel-sheet-${w}-${tenant}${tag}.png`) });
      }
      await ctx.close();
    }
    await browser.close();
  });
})();

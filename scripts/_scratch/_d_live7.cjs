// #FF1493 brand contrast (axe with the real generated theme CSS injected) + 320px unit-button targets + before/after-style shots.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const path = require("path");
const axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "_d_pink.css"), "utf8");
const BASE = "http://sflite.localhost:3300";
const SHOTS = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
const log = (k, v) => console.log(k, "=>", typeof v === "string" ? v : JSON.stringify(v));
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    for (const w of [1440, 390, 320]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, ...(w < 500 ? { isMobile: true, hasTouch: true } : {}) });
      const page = await ctx.newPage();
      await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
      await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
      await page.locator('button[aria-controls$="-s1-body"]').waitFor({ timeout: 90000 });
      await page.evaluate((c) => { const sh = new CSSStyleSheet(); sh.replaceSync(c); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sh]; }, css);
      const open = async (n) => { await page.waitForTimeout(450); const b = page.locator(`button[aria-controls$="-s${n}-body"]`); if ((await b.getAttribute("aria-expanded")) !== "true") await b.click(); await page.waitForTimeout(250); };
      await open(1); await page.getByRole("radio", { name: /Tomato/ }).first().click();
      await open(2); await page.getByRole("radio", { name: /MildewMaster/ }).first().click();
      await open(3); await page.getByRole("radio", { name: /^Low/ }).first().click(); await page.waitForTimeout(600);
      await open(4); await page.locator('input[inputmode="decimal"]').first().fill("4"); await page.waitForTimeout(500);
      const units = await page.evaluate(() => [...document.querySelectorAll('[aria-label="Area unit"] button')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
      log(`w${w} area-unit button sizes (w,h)`, units);
      if (w !== 320) {
        await page.evaluate(axeSrc);
        const r = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2aa", "wcag21aa", "wcag22aa"] } })).violations.map((v) => ({ id: v.id, n: v.nodes.length, sample: v.nodes[0].target.join(" ").slice(0, 80) })));
        log(`w${w} axe with #FF1493 theme`, r.length ? r : "0 violations");
      }
      await page.screenshot({ path: path.join(SHOTS, `dose-pink-${w}-sflite.png`) });
      await ctx.close();
    }
    await browser.close();
  });
})();

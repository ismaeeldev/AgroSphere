// chat bubble vs calculator peek bar / sheet at 390 and 320
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const path = require("path");
const SHOTS = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    for (const w of [390, 320]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 780 }, isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      await page.goto("http://sfdark.localhost:3300/precision-dose", { waitUntil: "load" });
      await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
      await page.locator('button[aria-controls$="-s1-body"]').waitFor({ timeout: 90000 });
      const open = async (n) => { await page.waitForTimeout(450); const b = page.locator(`button[aria-controls$="-s${n}-body"]`); if ((await b.getAttribute("aria-expanded")) !== "true") await b.click(); await page.waitForTimeout(250); };
      await open(1); await page.getByRole("radio", { name: /Tomato/ }).first().click();
      await open(2); await page.getByRole("radio", { name: /MildewMaster/ }).first().click();
      await open(3); await page.getByRole("radio", { name: /^Low/ }).first().click(); await page.waitForTimeout(600);
      await open(4); await page.locator('input[inputmode="decimal"]').first().fill("4"); await page.waitForTimeout(600);
      const rect = async (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; }, sel);
      const fab = await page.evaluate(() => { const e = [...document.querySelectorAll("button")].find((b) => /chat|assistant/i.test(b.getAttribute("aria-label") || "") && getComputedStyle(b).position === "fixed"); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), label: e.getAttribute("aria-label") }; });
      const peek = await rect('button[aria-controls$="-sheet"]');
      const toggle = peek; // the peek bar's chevron sits at its right end
      const overlap = (a, b) => !!a && !!b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
      // the chevron/close control occupies the right 5rem of the peek bar
      const peekCtl = peek && { l: peek.r - 80, t: peek.t, r: peek.r, b: peek.b };
      console.log(`w${w} chat fab`, JSON.stringify(fab), "peek", JSON.stringify(peek), "fab overlaps peek bar:", overlap(fab, peek), "fab overlaps peek control:", overlap(fab, peekCtl));
      await page.screenshot({ path: path.join(SHOTS, `dose-chat-closed-${w}-sfdark.png`) });
      await page.locator('button[aria-controls$="-sheet"]').click(); await page.waitForTimeout(600);
      const fab2 = await page.evaluate(() => { const e = [...document.querySelectorAll("button")].find((b) => /chat|assistant/i.test(b.getAttribute("aria-label") || "") && getComputedStyle(b).position === "fixed"); if (!e) return null; const r = e.getBoundingClientRect(); const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return { b: Math.round(r.bottom), centreHit: top && (top.closest("aside") ? "sheet" : top.closest("[aria-label]") ? top.closest("[aria-label]").getAttribute("aria-label") : top.tagName) }; });
      const closeBtn = await rect('button[aria-controls$="-sheet"]');
      const hit = await page.evaluate((r) => { if (!r) return null; const e = document.elementFromPoint(r.r - 30, (r.t + r.b) / 2); return e && (e.closest("button") ? e.closest("button").getAttribute("aria-controls") || e.closest("button").getAttribute("aria-label") : e.tagName); }, closeBtn);
      console.log(`w${w} sheet open: close-control hit target`, JSON.stringify(hit), "fab centre hit", JSON.stringify(fab2));
      await page.screenshot({ path: path.join(SHOTS, `dose-chat-open-${w}-sfdark.png`) });
      await ctx.close();
    }
    await browser.close();
  });
})();

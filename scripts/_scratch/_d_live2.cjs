// Agent D live pass 2: restricted + add to cart, phone bottom sheet, print, offline, keyboard/ARIA, multi-width screenshots.
// node scripts/_scratch/_d_live2.cjs <tenant> <flow: restricted|sheet|print|shots|kbd|all> [tag]
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const path = require("path");
const tenant = process.argv[2] || "sflite";
const flow = process.argv[3] || "all";
const tag = process.argv[4] || "";
const BASE = `http://${tenant}.localhost:3300`;
const SHOTS = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
const log = (k, v) => console.log(k, "=>", typeof v === "string" ? v : JSON.stringify(v));
const INIT = `(() => { window.__cls = { total: 0, entries: [] }; new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue; window.__cls.total += e.value; window.__cls.entries.push({ v: +e.value.toFixed(5), t: Math.round(e.startTime) }); } }).observe({ type: 'layout-shift', buffered: true }); })();`;
const cls = (page) => page.evaluate(() => window.__cls.total);

async function openStep(page, n) {
  const btn = page.locator(`button[aria-controls$="-s${n}-body"]`);
  if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
  await page.waitForTimeout(250);
}
async function pick(page, name) {
  const r = page.getByRole("radio", { name: new RegExp(name, "i") }).first();
  await r.waitFor({ state: "visible", timeout: 8000 });
  await r.click();
}
async function setup(page, product, severity, area, unit) {
  await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "load" });
  await openStep(page, 1); await pick(page, "Tomato");
  await openStep(page, 2); await pick(page, product);
  await openStep(page, 3); await pick(page, severity); await page.waitForTimeout(600);
  await openStep(page, 4);
  await page.getByRole("radio", { name: new RegExp("^" + unit + "$", "i") }).first().click();
  await page.locator('input[inputmode="decimal"]').first().fill(area);
  await page.waitForTimeout(400);
}
const qty = async (page) => (await page.locator('[data-testid="dose-quantity"]').first().innerText().catch(() => "-")).replace(/\s+/g, " ");

(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const mk = async (w, h = 900, extra = {}) => { const c = await browser.newContext({ viewport: { width: w, height: h }, ...extra }); await c.addInitScript(INIT); return c; };

    if (flow === "restricted" || flow === "all") {
      const ctx = await mk(1440); const page = await ctx.newPage();
      await setup(page, "WeedClear", "Low", "1", "acre");
      const add = page.getByRole("button", { name: /to cart/i }).first();
      log("restricted notice shown", await page.locator('[data-testid="dose-licence"]').count());
      log("add disabled before ack", await add.isDisabled());
      await page.screenshot({ path: path.join(SHOTS, `dose-restricted-1440-${tenant}${tag}.png`) });
      await page.getByLabel(/allowed to buy and use/i).check();
      log("add enabled after ack", !(await add.isDisabled()));
      log("WeedClear qty (0.6 L x 1.25 = 0.75 L; expect 750 mL)", await qty(page));
      const before = await page.evaluate(() => document.cookie.length);
      await add.click();
      await page.waitForTimeout(3000);
      log("after click button text", (await add.innerText()).replace(/\s+/g, " "));
      const cart = await page.request.get(BASE + "/cart");
      log("cart page status", cart.status());
      await page.goto(BASE + "/cart", { waitUntil: "load" });
      log("cart has WeedClear", /WeedClear/.test(await page.content()));
      await ctx.close();
    }

    if (flow === "sheet" || flow === "all") {
      for (const w of [390, 320]) {
        const ctx = await mk(w, 780, { isMobile: true, hasTouch: true }); const page = await ctx.newPage();
        await setup(page, "MildewMaster", "Low", "4", "acre");
        const peek = page.locator('button[aria-controls$="-sheet"]');
        log(`w${w} peek visible`, await peek.isVisible());
        const c0 = await cls(page);
        await page.screenshot({ path: path.join(SHOTS, `dose-sheet-closed-${w}-${tenant}${tag}.png`) });
        await peek.click();
        await page.waitForTimeout(500);
        const open = await peek.getAttribute("aria-expanded");
        log(`w${w} expanded`, open);
        log(`w${w} dialog role`, await page.locator('aside[role="dialog"]').count());
        log(`w${w} html overflow`, await page.evaluate(() => document.documentElement.style.overflow));
        await page.screenshot({ path: path.join(SHOTS, `dose-sheet-open-${w}-${tenant}${tag}.png`) });
        // focus trap: tab many times, focus must stay inside the aside
        let inside = true;
        for (let i = 0; i < 30; i++) { await page.keyboard.press("Tab"); const ok = await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest("aside")); if (!ok) { inside = false; break; } }
        log(`w${w} focus stays in sheet over 30 tabs`, inside);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(500);
        log(`w${w} closed by Esc`, await peek.getAttribute("aria-expanded"));
        log(`w${w} focus back on peek`, await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("aria-controls")));
        await peek.click(); await page.waitForTimeout(400);
        await page.mouse.click(w / 2, 40); await page.waitForTimeout(400);
        log(`w${w} closed by backdrop`, await peek.getAttribute("aria-expanded"));
        log(`w${w} horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth));
        log(`w${w} CLS during open/close`, +( (await cls(page)) - c0).toFixed(5));
        await ctx.close();
      }
    }

    if (flow === "print" || flow === "all") {
      const ctx = await mk(1024); const page = await ctx.newPage();
      await setup(page, "MildewMaster", "Low", "4", "acre");
      await page.emulateMedia({ media: "print" });
      await page.screenshot({ path: path.join(SHOTS, `dose-print-${tenant}${tag}.png`), fullPage: true });
      const vis = await page.evaluate(() => ({ steps: !!document.querySelector("ol") && getComputedStyle(document.querySelector("ol").closest("div")).display, result: !!document.querySelector('[data-testid="dose-result"]') }));
      log("print", vis);
      await page.pdf({ path: path.join(SHOTS, `dose-print-${tenant}${tag}.pdf`) }).catch((e) => log("pdf", String(e).slice(0, 80)));
      await ctx.close();
    }

    if (flow === "offline" || flow === "all") {
      const ctx = await mk(1024); const page = await ctx.newPage();
      await setup(page, "MildewMaster", "Low", "4", "acre");
      await ctx.setOffline(true);
      await page.waitForTimeout(600);
      log("offline notice", await page.getByText(/You are offline/).count());
      log("offline still computes", await qty(page));
      log("offline add disabled", await page.getByRole("button", { name: /to cart/i }).first().isDisabled());
      await page.screenshot({ path: path.join(SHOTS, `dose-offline-1024-${tenant}${tag}.png`) });
      await ctx.setOffline(false);
      await ctx.close();
    }

    if (flow === "kbd" || flow === "all") {
      const ctx = await mk(1280); const page = await ctx.newPage();
      await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: "load" });
      // keyboard only: tab to first crop radio, Enter, etc.
      const names = [];
      for (let i = 0; i < 14; i++) { await page.keyboard.press("Tab"); names.push(await page.evaluate(() => { const e = document.activeElement; return (e && (e.getAttribute("aria-label") || e.textContent || e.tagName)).toString().trim().slice(0, 28); })); }
      log("tab order sample", names);
      const focusVisible = await page.evaluate(() => { const e = document.activeElement; const cs = getComputedStyle(e); return { outline: cs.outlineStyle, shadow: cs.boxShadow.slice(0, 40) }; });
      log("focus ring on active control", focusVisible);
      log("live regions", await page.evaluate(() => [...document.querySelectorAll("[aria-live]")].map((e) => e.getAttribute("aria-live") + ":" + (e.id || e.tagName)).slice(0, 8)));
      await ctx.close();
    }

    if (flow === "shots") {
      for (const w of [1440, 1280, 1024, 768, 390, 320]) {
        const ctx = await mk(w, 900, w <= 768 ? { isMobile: true, hasTouch: true } : {}); const page = await ctx.newPage();
        await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(SHOTS, `precision-dose-${w}-${tenant}${tag}.png`), fullPage: false });
        log(`shot ${w}`, { overflowX: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), cls: await cls(page) });
        await ctx.close();
      }
    }
    await browser.close();
  });
})();

// Agent D final live pass: a11y tree, keyboard-only, zoom/targets/scroll, contrast, web vitals, offline stale, dashboard walk.
// node scripts/_scratch/_d_live6.cjs <tenant> <flow...>
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const path = require("path");
const tenant = process.argv[2] || "sflite";
const flows = process.argv.slice(3);
const BASE = `http://${tenant}.localhost:3300`;
const SHOTS = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
const log = (k, v) => console.log(k, "=>", typeof v === "string" ? v : JSON.stringify(v));
const want = (f) => flows.includes(f) || flows.includes("all");
async function ready(page) { await page.locator('button[aria-controls$="-s1-body"]').waitFor({ timeout: 90000 }); }
const open = async (page, n) => { await page.waitForTimeout(450); const b = page.locator(`button[aria-controls$="-s${n}-body"]`); if ((await b.getAttribute("aria-expanded")) !== "true") await b.click(); await page.waitForTimeout(250); };
async function fresh(page, product = "MildewMaster", area = "4") {
  await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" }); await ready(page);
  await open(page, 1); await page.getByRole("radio", { name: /Tomato/ }).first().click();
  await open(page, 2); await page.getByRole("radio", { name: new RegExp(product) }).first().click();
  await open(page, 3); await page.getByRole("radio", { name: /^Low/ }).first().click(); await page.waitForTimeout(600);
  await open(page, 4); await page.locator('input[inputmode="decimal"]').first().fill(area); await page.waitForTimeout(500);
}
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    if (want("a11y")) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage();
      await fresh(page);
      const snap = await page.locator("aside[aria-label='Your dose']").ariaSnapshot();
      log("a11y tree (aside) head", snap.split("\n").slice(0, 22).join(" | ").slice(0, 900));
      const live = await page.evaluate(() => [...document.querySelectorAll("[aria-live]")].map((e) => ({ live: e.getAttribute("aria-live"), text: (e.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120) })));
      log("live regions content", live);
      await ctx.close();
    }
    if (want("kbd")) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage();
      await page.goto(BASE + "/precision-dose", { waitUntil: "load" }); await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" }); await ready(page);
      const focusLabel = () => page.evaluate(() => { const e = document.activeElement; return ((e && (e.getAttribute("aria-label") || e.textContent || e.tagName)) || "").toString().trim().slice(0, 30); });
      const tabTo = async (re, max = 60) => { for (let i = 0; i < max; i++) { await page.keyboard.press("Tab"); if (re.test(await focusLabel())) return true; } return false; };
      // jump straight to the calculator's first step button
      await page.locator('button[aria-controls$="-s1-body"]').focus();
      log("kbd tab to Tomato", await tabTo(/Tomato/)); await page.keyboard.press("Space"); await page.waitForTimeout(700);
      log("kbd step 2 open + tab to MildewMaster", await tabTo(/MildewMaster/, 30)); await page.keyboard.press("Space"); await page.waitForTimeout(700);
      log("kbd tab to Low", await tabTo(/^Low/, 30)); await page.keyboard.press("Space"); await page.waitForTimeout(700);
      log("kbd tab to area input", await tabTo(/^$/, 30));
      await page.locator('input[inputmode="decimal"]').first().focus(); await page.keyboard.type("4"); await page.waitForTimeout(500);
      log("kbd result shown", await page.locator('[data-testid="dose-result"]').count());
      const add = page.getByRole("button", { name: /to cart/i }).first(); await add.waitFor({ timeout: 8000 }).catch(() => {}); await add.focus({ timeout: 3000 }).catch(() => {});
      log("kbd add button reachable + focus ring", await page.evaluate(() => getComputedStyle(document.activeElement).boxShadow.slice(0, 40)));
      await page.screenshot({ path: path.join(SHOTS, `dose-kbd-1440-${tenant}.png`) });
      await ctx.close();
    }
    if (want("zoom")) {
      for (const w of [320, 390, 768, 1024, 1440, 1920]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: 900 } }); const page = await ctx.newPage();
        await fresh(page);
        const r = await page.evaluate(() => {
          const small = [...document.querySelectorAll("main button, main a, main input, aside button, aside a, aside input")].filter((e) => e.offsetParent !== null).map((e) => { const b = e.getBoundingClientRect(); return { n: (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 24), w: Math.round(b.width), h: Math.round(b.height), t: e.type }; }).filter((x) => (x.h < 44 || x.w < 44) && x.t !== "checkbox" && x.t !== "radio");
          return { overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth, small: small.slice(0, 6), nSmall: small.length };
        });
        log(`w${w} overflow/targets`, r);
        await ctx.close();
      }
      // 200% zoom = half-width CSS viewport at 2x DPR
      const ctx = await browser.newContext({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 }); const page = await ctx.newPage();
      await fresh(page);
      log("200% zoom overflowX", await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth));
      await page.screenshot({ path: path.join(SHOTS, `dose-zoom200-${tenant}.png`) });
      await ctx.close();
    }
    if (want("contrast")) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage();
      await fresh(page);
      const pairs = await page.evaluate(() => {
        const parse = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const bgOf = (e) => { for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; const m = c.match(/[\d.]+/g); if (m && (m.length < 4 || Number(m[3]) > 0.9)) return parse(c); } return [255, 255, 255]; };
        const sel = ['[data-testid="dose-quantity"] span', '[data-testid="dose-hero-note"]', "aside button.bg-primary", "aside li span.text-muted-foreground", "aside .text-xs.text-muted-foreground", "main label"];
        return sel.map((s) => { const e = document.querySelector(s); if (!e) return { s, none: true }; return { s, fg: parse(getComputedStyle(e).color), bg: bgOf(e) }; });
      });
      log(`contrast ${tenant}`, pairs.map((p) => (p.none ? `${p.s} none` : `${p.s} ${ratio(p.fg, p.bg).toFixed(2)}`)));
      await ctx.close();
    }
    if (want("vitals")) {
      for (const mobile of [false, true]) {
        const runs = [];
        for (let i = 0; i < 3; i++) {
          const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
          const page = await ctx.newPage();
          const cdp = await ctx.newCDPSession(page);
          await cdp.send("Emulation.setCPUThrottlingRate", { rate: mobile ? 4 : 2 });
          await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", mobile ? { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 94000 } : { offline: false, latency: 40, downloadThroughput: 1500000, uploadThroughput: 750000 });
          await page.addInitScript(`window.__v={lcp:0,cls:0};new PerformanceObserver((l)=>{for(const e of l.getEntries())window.__v.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver((l)=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__v.cls+=e.value}).observe({type:'layout-shift',buffered:true});`);
          await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
          await page.waitForTimeout(3000);
          const v = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; return { lcp: Math.round(window.__v.lcp), cls: +window.__v.cls.toFixed(4), ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd) }; });
          runs.push(v); await ctx.close();
        }
        const med = (k) => runs.map((r) => r[k]).sort((a, b) => a - b)[1];
        log(`vitals ${mobile ? "mobile(4x cpu, slow 4g)" : "desktop(2x cpu)"} median`, { lcp: med("lcp"), cls: med("cls"), ttfb: med("ttfb"), runs });
      }
    }
    if (want("offline")) {
      const ctx = await browser.newContext({ viewport: { width: 1024, height: 800 } }); const page = await ctx.newPage();
      await fresh(page);
      await page.reload({ waitUntil: "load" }); await ready(page); // second load: restore from storage
      await ctx.setOffline(true); await page.waitForTimeout(700);
      log("offline notice", await page.getByText(/You are offline/).count());
      log("offline still shows saved answers + dose", (await page.locator('[data-testid="dose-quantity"]').first().innerText().catch(() => "none")).replace(/\s+/g, " "));
      log("offline mentions stale prices/stock", await page.getByText(/may be out of date/).count());
      await page.screenshot({ path: path.join(SHOTS, `dose-offline-stale-1024-${tenant}.png`) });
      await ctx.close();
    }
    if (want("dash")) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage();
      await page.goto(BASE + "/dashboard/login", { waitUntil: "load" });
      await page.fill("#email", "demo@agrosphere.com"); await page.fill("#password", "AgroDemo2026!"); await page.locator("form button[type=submit]").first().click(); await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 120000 }).catch(() => {}); await page.waitForTimeout(2000);
      log("dash after login url", page.url());
      await page.goto(BASE + "/dashboard/dosage-calculator/products", { waitUntil: "load" }); await page.waitForTimeout(3000);
      await page.getByRole("button", { name: /edit/i }).first().click().catch(() => {});
      await page.waitForTimeout(1200);
      const dlg = page.getByRole("dialog");
      log("dialog open", await dlg.count());
      log("dialog has new fields", await page.evaluate(() => ["Label limits and verification", "Seed treatment", "Growth stages", "Do NOT mix", "Guidance source", "checked these numbers"].map((t) => [t, document.body.innerText.includes(t)])));
      await page.screenshot({ path: path.join(SHOTS, `dosage-dialog-1440-${tenant}.png`) });
      // untick verify and save -> unverified
      const verify = dlg.getByLabel(/checked these numbers/i);
      log("verify initially checked", await verify.isChecked().catch(() => "n/a"));
      await verify.uncheck().catch(() => {});
      await dlg.getByRole("button", { name: /save changes/i }).click().catch(() => {});
      await page.waitForTimeout(3000);
      await page.goto(BASE + "/precision-dose", { waitUntil: "load" }); await ready(page);
      const txt = await page.getByRole("radio").evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()).filter((t) => /pending|Label guidance/.test(t)));
      log("storefront after unverify (one product should say pending)", txt);
      await ctx.close();
    }
    await browser.close();
  });
})();

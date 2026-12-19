// Agent D live pass 3: diagnose idle height, dose CLS while typing/changing unit, axe scan, link names.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const path = require("path");
const axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const BASE = "http://sflite.localhost:3300";
const log = (k, v) => console.log(k, "=>", typeof v === "string" ? v : JSON.stringify(v));
const INIT = `(() => { window.__cls = { total: 0, entries: [] }; new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue; window.__cls.total += e.value; window.__cls.entries.push({ v: +e.value.toFixed(5), t: Math.round(e.startTime), src: (e.sources||[]).slice(0,2).map((s)=>s.node&&s.node.nodeName+"."+String(s.node.className||"").slice(0,30)) }); } }).observe({ type: 'layout-shift', buffered: true }); })();`;
async function axe(page, name) {
  await page.evaluate(axeSrc);
  const r = await page.evaluate(async () => { const x = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } }); return x.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0].target.join(" ").slice(0, 90) })); });
  log("axe " + name, r.length ? r : "0 violations");
}
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    // --- diagnose idle zone height
    for (const w of []) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 } }); await ctx.addInitScript(INIT);
      const page = await ctx.newPage();
      await page.goto(BASE + "/diagnose", { waitUntil: "load" });
      await page.waitForTimeout(5000);
      const dis = page.getByRole("button", { name: /I understand/ });
      const before = await page.evaluate(() => ({ wrap: document.querySelector('[tabindex="-1"].outline-none').getBoundingClientRect().height, foot: document.querySelector("footer").getBoundingClientRect().top + scrollY }));
      if (await dis.count()) { await dis.click(); await page.waitForTimeout(1200); }
      const after = await page.evaluate(() => ({ wrap: document.querySelector('[tabindex="-1"].outline-none').getBoundingClientRect().height, foot: document.querySelector("footer").getBoundingClientRect().top + scrollY, zone: (document.querySelector("div.border-dashed") || {getBoundingClientRect: () => ({height: null})}).getBoundingClientRect().height }));
      log(`diagnose ${w} heights before/after ack`, { before, after, cls: await page.evaluate(() => window.__cls) });
      await ctx.close();
    }
    // --- dose: CLS while typing and changing unit; axe; link names
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); await ctx.addInitScript(INIT);
      const page = await ctx.newPage();
      await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
      await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
      const open = async (n) => { const b = page.locator(`button[aria-controls$="-s${n}-body"]`); if ((await b.getAttribute("aria-expanded")) !== "true") await b.click(); await page.waitForTimeout(250); };
      await page.locator('button[aria-controls$="-s1-body"]').waitFor();
      await open(1); await page.getByRole("radio", { name: /Tomato/ }).first().click();
      await open(2); await page.getByRole("radio", { name: /MildewMaster/ }).first().click();
      await open(3); await page.getByRole("radio", { name: /^Low/ }).first().click(); await page.waitForTimeout(600);
      await open(4);
      await axe(page, "/precision-dose (steps, no result)");
      const c0 = await page.evaluate(() => window.__cls.total);
      const input = page.locator('input[inputmode="decimal"]').first();
      for (const v of ["1", "12", "12.", "12.5", "125", "1250", "", "3", "30", "300"]) { await input.fill(v); await page.waitForTimeout(250); }
      const c1 = await page.evaluate(() => window.__cls.total);
      log("CLS typing area 1->300 (10 edits)", +(c1 - c0).toFixed(5));
      await input.fill("4"); await page.waitForTimeout(300);
      const c2 = await page.evaluate(() => window.__cls.total);
      for (const u of ["hectare", "kanal", "marla", "sq m", "acre"]) { await page.getByRole("radio", { name: new RegExp("^" + u + "$", "i") }).first().click(); await page.waitForTimeout(350); }
      await page.getByRole("radio", { name: /^imperial$/i }).click(); await page.waitForTimeout(300);
      await page.getByRole("radio", { name: /^metric$/i }).click(); await page.waitForTimeout(300);
      const c3 = await page.evaluate(() => window.__cls.total);
      log("CLS changing unit x5 + metric/imperial", +(c3 - c2).toFixed(5));
      log("CLS entries", await page.evaluate(() => window.__cls.entries.slice(-5)));
      await axe(page, "/precision-dose (with result)");
      await ctx.close();
    }
    for (const route of ["/case-studies", "/our-story"]) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(BASE + route, { waitUntil: "load" }); await page.waitForTimeout(1500);
      const names = await page.evaluate(() => [...document.querySelectorAll("main a[href^='/case-studies/'], a[href^='/case-studies/']")].slice(0, 4).map((a) => (a.getAttribute("aria-label") || a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 110)));
      log("link names " + route, names);
      await axe(page, route);
      await ctx.close();
    }
    await browser.close();
  });
})();

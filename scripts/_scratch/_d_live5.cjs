// Demo (read-only: browse only, nothing is added) product walk + accessible names of case cards.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const path = require("path");
const log = (k, v) => console.log(k, "=>", typeof v === "string" ? v : JSON.stringify(v));
const SHOTS = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("http://demo.localhost:3300/precision-dose", { waitUntil: "load" });
    await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
    const open = async (n) => { await page.waitForTimeout(450); const b = page.locator(`button[aria-controls$="-s${n}-body"]`); if ((await b.getAttribute("aria-expanded")) !== "true") await b.click(); await page.waitForTimeout(250); };
    await page.locator('button[aria-controls$="-s1-body"]').waitFor();
    await open(1); await page.getByRole("radio", { name: /Tomato/ }).first().click();
    await open(2);
    const products = await page.getByRole("radio").evaluateAll((els) => els.map((e) => (e.textContent || "").replace(/\s+/g, " ").trim()).filter((t) => /Label guidance|pending/.test(t)));
    log("demo products and their guidance line", products);
    await page.getByRole("radio", { name: /MildewMaster/ }).first().click();
    await open(3); await page.getByRole("radio", { name: /^Low/ }).first().click();
    await open(4); await page.locator('input[inputmode="decimal"]').first().fill("4"); await page.waitForTimeout(500);
    const res = (await page.locator('[data-testid="dose-result"], [data-testid="dose-refused"], [data-testid="dose-needs-choice"]').first().innerText().catch(() => "NONE")).replace(/\s+/g, " ").slice(0, 260);
    log("demo MildewMaster 4 acres", res);
    await page.screenshot({ path: path.join(SHOTS, "dose-demo-walk-1440.png") });
    await page.goto("http://demo.localhost:3300/case-studies", { waitUntil: "load" });
    await page.waitForTimeout(1200);
    const names = await page.evaluate(() => [...document.querySelectorAll('a[href^="/case-studies/"]')].slice(0, 3).map((a) => { const ids = (a.getAttribute("aria-labelledby") || "").split(" "); return { labelledby: ids.map((i) => (document.getElementById(i) || {}).textContent).join(" ").trim().slice(0, 80), describedby: ((document.getElementById((a.getAttribute("aria-describedby") || "").split(" ")[0]) || {}).textContent || "").trim().slice(0, 60) }; }));
    log("case card accessible name (aria-labelledby heading) + description", names);
    await browser.close();
  });
})();

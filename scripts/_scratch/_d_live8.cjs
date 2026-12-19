const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto("http://sflite.localhost:3300/precision-dose", { waitUntil: "load" });
    await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "load" });
    await page.locator('button[aria-controls$="-s1-body"]').waitFor({ timeout: 90000 });
    await page.waitForTimeout(500); await page.getByRole("radio", { name: /Tomato/ }).first().click();
    await page.waitForTimeout(900);
    const txt = await page.getByRole("radio").evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()).filter((t) => /pending|Label guidance/.test(t)));
    console.log("storefront guidance lines after dashboard unverify =>", JSON.stringify(txt));
    await browser.close();
  });
})();

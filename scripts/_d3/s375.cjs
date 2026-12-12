const { chromium, withBrowserLock } = require("./lib.cjs");
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 375, height: 800 } })).newPage();
  await page.goto("http://demo.localhost:3300/", { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(4000);
  const btns = page.getByRole("button", { name: /Search products/ });
  console.log("count", await btns.count(), await btns.evaluateAll((a) => a.map((x) => x.getBoundingClientRect().width + "x" + (x.offsetParent !== null))));
  for (let i = 0; i < 2; i++) {
    const t = page.locator("button[aria-label='Search products']:visible").first(); await t.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
    const inDlg = await page.evaluate(() => !!document.activeElement.closest("[role=dialog]"));
    await page.keyboard.press("Escape"); await page.waitForTimeout(800);
    console.log("run", i, "focusInDialog", inDlg, "after Esc:", await page.evaluate(() => document.activeElement.getAttribute("aria-label") || document.activeElement.tagName));
  }
  await b.close(); }); })();

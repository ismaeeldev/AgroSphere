const { chromium, withBrowserLock } = require("./lib.cjs");
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto("http://d3a.localhost:3300/products/dm_d3a_bprd_agr-frt-001", { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(5000);
  const cart = () => page.getByRole("button", { name: /^Cart/ }).first().getAttribute("aria-label").catch(() => null);
  console.log("before", await cart());
  let n = 0; for (; n < 80; n++) { await page.keyboard.press("Tab"); const l = await page.evaluate(() => document.activeElement.textContent.trim()); if (/^add to cart/i.test(l)) break; }
  await page.keyboard.press("Enter"); await page.waitForTimeout(2500);
  console.log("tabs", n + 1, "after", await cart()); await page.goto("http://d3a.localhost:3300/cart", { waitUntil: "load" }); await page.waitForTimeout(3000); console.log("cart has RootBoost:", await page.getByText("RootBoost X").count());
  await b.close(); }); })();

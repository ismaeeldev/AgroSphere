const { chromium } = require("playwright"); const { withBrowserLock } = require("../dev/browserlock.cjs");
(async () => { await withBrowserLock(async () => { const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await c.newPage();
  await p.goto(process.argv[2] + "/products", { waitUntil: "load" }); const h = await p.locator('h3 a[href^="/products/"]').first().getAttribute("href");
  await p.goto(process.argv[2] + h, { waitUntil: "load" }); await p.waitForTimeout(1500);
  await p.getByRole("button", { name: /Add to Cart/ }).first().focus(); await p.keyboard.press("Enter");
  try { await p.locator("[data-sonner-toast]").first().waitFor({ timeout: 15000 }); console.log("toast:", JSON.stringify(await p.locator("[data-sonner-toast]").allInnerTexts())); } catch { console.log("NO TOAST in 15s"); }
  console.log("button text after:", JSON.stringify(await p.getByRole("button", { name: /cart|added/i }).allInnerTexts()));
  await b.close(); }); })();

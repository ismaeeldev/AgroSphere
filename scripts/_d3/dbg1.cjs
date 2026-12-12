const { chromium, withBrowserLock, active } = require("./lib.cjs");
(async () => { await withBrowserLock(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage();
  await page.goto("http://demo.localhost:3300/", { waitUntil: "load", timeout: 60000 }); await page.waitForTimeout(2500);
  const info = () => page.evaluate(() => { const a = document.activeElement; const d = a && a.closest("[role=dialog]"); return { el: a ? (a.getAttribute("aria-label") || a.tagName + ":" + (a.textContent || "").trim().slice(0, 25)) : null, inDialog: d ? (d.getAttribute("aria-label") || "dlg") + (d.hidden ? "(hidden)" : "") : null, dialogs: [...document.querySelectorAll("[role=dialog]")].map((x) => (x.getAttribute("aria-label") || x.id) + (x.hidden ? "(hidden)" : "")) }; });
  // chat
  await page.getByRole("button", { name: /Open .* chat/ }).first().click(); await page.waitForTimeout(800);
  console.log("chat opened:", JSON.stringify(await info()));
  const seq = []; for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); seq.push((await info()).el); } console.log("chat Tab seq", seq.join(" | "));
  await page.keyboard.press("Escape"); await page.waitForTimeout(500);
  console.log("chat after Esc visible dialogs:", await page.locator("[role=dialog]:visible").count(), JSON.stringify(await info()));
  // cart
  await page.getByRole("button", { name: /cart/i }).first().click(); await page.waitForTimeout(1200);
  console.log("cart opened:", JSON.stringify(await info()));
  const s2 = []; for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); const x = await info(); s2.push(`${x.el}[${x.inDialog ? "in" : "OUT"}]`); } console.log("cart Tab seq", s2.join(" | "));
  await page.keyboard.press("Escape"); await page.waitForTimeout(600); console.log("cart after Esc", JSON.stringify(await info()));
  // mobile nav at 375
  await page.setViewportSize({ width: 375, height: 800 }); await page.waitForTimeout(800);
  const menu = page.getByRole("button", { name: /Open menu/ }); await menu.first().click(); await page.waitForTimeout(800);
  console.log("menu opened:", JSON.stringify(await info()), "html:", (await page.evaluate(() => { const b = document.querySelector("[aria-expanded=true][aria-label*=menu i]"); return b ? b.getAttribute("aria-controls") : "no expanded"; })));
  const s3 = []; for (let i = 0; i < 16; i++) { await page.keyboard.press("Tab"); const x = await info(); s3.push(`${x.el}`); } console.log("menu Tab seq", s3.join(" | "));
  await page.keyboard.press("Escape"); await page.waitForTimeout(500); console.log("menu after Esc", JSON.stringify(await info()), "expanded still:", await page.locator("[aria-expanded=true][aria-label*=menu i]").count());
  await browser.close(); }); })();

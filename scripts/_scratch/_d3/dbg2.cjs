const { chromium, withBrowserLock, rec, ownerLoginApi, active, tabTrap, DLG } = require("./lib.cjs");
const H = "http://d3a.localhost:3300";
(async () => { await withBrowserLock(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ownerLoginApi(ctx, H); const page = await ctx.newPage();
  const fo = async (l) => console.log(l, await active(page), await page.evaluate(() => document.activeElement && document.activeElement.className.toString().slice(0, 40)));
  for (const k of [1, 2]) {
    await page.goto(H + "/dashboard/agents", { waitUntil: "load", timeout: 90000 }); await page.waitForTimeout(3000);
    await page.getByRole("button", { name: "Add Officer" }).first().click(); await page.waitForTimeout(1000); await fo("opened");
    await page.keyboard.press("Escape"); await page.waitForTimeout(400); await fo("after Esc +0.4s");
    await page.waitForTimeout(1500); await fo("after Esc +1.9s"); console.log("dialogs", await page.locator(DLG).count());
  }
  // subscribers delete tab trap
  await page.goto(H + "/dashboard/subscribers", { waitUntil: "load", timeout: 90000 }); await page.waitForTimeout(3000);
  const a = page.getByRole("button", { name: /Actions for subscriber/ }).first(); await a.click(); await page.waitForTimeout(400);
  await page.getByRole("menuitem", { name: /Delete/ }).click(); await page.waitForTimeout(700);
  const seq = []; for (let i = 0; i < 10; i++) { await page.keyboard.press("Tab"); seq.push(await page.evaluate(() => { const x = document.activeElement; return (x.tagName + ":" + (x.getAttribute("aria-label") || x.textContent || "").trim().slice(0, 18) + (x.closest("[role=alertdialog],[role=dialog]") ? "[in]" : "[OUT]")); })); }
  console.log(seq.join(" | "));
  console.log("trap verdict", JSON.stringify(await tabTrap(page)));
  await page.keyboard.press("Escape");
  await browser.close(); }); })();

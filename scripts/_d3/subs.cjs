const { chromium, withBrowserLock, rec, ownerLoginApi, DLG, tabTrap } = require("./lib.cjs");
const H = "http://d3a.localhost:3300";
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); await ownerLoginApi(ctx, H); const page = await ctx.newPage();
  await page.goto(H + "/dashboard/subscribers", { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(6000);
  const t = page.getByRole("button", { name: /Actions for subscriber/ }).first(); await t.evaluate((x) => x.setAttribute("data-d3-trig", "1"));
  await t.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  await page.getByRole("menuitem", { name: /Delete/ }).click(); await page.waitForTimeout(900);
  const tr = await tabTrap(page); await page.keyboard.press("Escape"); await page.waitForTimeout(700);
  const closed = (await page.locator(DLG).count()) === 0;
  const ret = await page.evaluate(() => { const a = document.activeElement; return !!a && (a.hasAttribute("data-d3-trig") || !!a.closest("[data-d3-trig]")); });
  rec(tr.initial && tr.ok && closed && ret, "subscribers delete AlertDialog", `initialInside=${tr.initial} trapped=${tr.ok} closedOnEsc=${closed} focusReturned=${ret}`);
  await b.close(); }); })().catch((e) => { console.error(e); process.exit(1); });

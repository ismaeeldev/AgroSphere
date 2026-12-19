// Row-action menus: open "Actions for ..." with the keyboard (focus + Enter), pick each destructive/status item with arrow keys + Enter,
// probe the resulting dialog: focus inside, Tab trap, Esc closes, focus returns to the trigger.
const { chromium, withBrowserLock, rec, ownerLoginApi, DLG, tabTrap } = require("./lib.cjs");
const H = "http://d3a.localhost:3300";
const URLS = (process.env.D3_URLS || "/dashboard/products,/dashboard/orders").split(",");
const WANT = /delete|archive|refund|status|cancel|processing|ship|deliver|remove|unpublish|restock|mark/i;
(async () => { await withBrowserLock(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ownerLoginApi(ctx, H); const page = await ctx.newPage();
  for (const u of URLS) {
    await page.goto(H + u, { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(5000);
    const trig = page.getByRole("button", { name: /^Actions for/ });
    const n = Math.min(await trig.count(), 3); console.log("rows", u, n);
    const tried = new Set();
    for (let r = 0; r < n; r++) {
      for (let k = 0; k < 8; k++) {
        await page.goto(H + u, { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(4000);
        const t = page.getByRole("button", { name: /^Actions for/ }).nth(r);
        await t.evaluate((b) => b.setAttribute("data-d3-trig", "1"));
        await t.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
        const items = await page.locator("[role=menuitem]").allTextContents();
        if (k >= items.length) { await page.keyboard.press("Escape"); break; }
        const name = items[k].trim(); if (k === 0) console.log("items", u, r, JSON.stringify(items));
        if (!WANT.test(name) || tried.has(u + r + name)) { await page.keyboard.press("Escape"); continue; }
        tried.add(u + r + name);
        await page.locator("[role=menuitem]").nth(k).click(); await page.waitForTimeout(900);
        if (!(await page.locator(DLG).count())) { rec(true, `${u} row${r} "${name}"`, "no dialog (acts directly or navigates)"); continue; }
        const tr = await tabTrap(page);
        await page.keyboard.press("Escape"); await page.waitForTimeout(700);
        const closed = (await page.locator(DLG).count()) === 0;
        const fa = await page.evaluate(() => { const a = document.activeElement; return !!a && (a.hasAttribute("data-d3-trig") || !!a.closest("[data-d3-trig]")); });
        rec(tr.initial && tr.ok && closed && fa, `${u} row${r} menu "${name}" dialog`, `initialInside=${tr.initial} trapped=${tr.ok} closedOnEsc=${closed} focusReturnedToRowTrigger=${fa}`);
      }
    }
  }
  await browser.close(); }); })().catch((e) => { console.error(e); process.exit(1); });

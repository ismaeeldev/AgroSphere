const { chromium, withBrowserLock, rec, ownerLoginApi, explore, probe2 } = require("./lib.cjs");
const H = "http://d3a.localhost:3300";
(async () => { await withBrowserLock(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const st = await ownerLoginApi(ctx, H); rec(st === 200, "owner login (api)", String(st));
  const page = await ctx.newPage();
  const pages = (process.env.D3_PAGES || "products,orders,staff,settings,categories,discounts,agents,bundles,reviews,customers,subscribers,case-studies,dosage-calculator,account,billing,pages,theme").split(",");
  await page.goto(H + "/dashboard", { waitUntil: "load", timeout: 60000 }); await page.waitForTimeout(2500);
  const sb = page.getByRole("button", { name: /^Search/ });
  if (await sb.count()) await probe2(page, "dashboard command palette (search button)", sb.first());
  await page.goto(H + "/dashboard", { waitUntil: "load", timeout: 60000 }); await page.waitForTimeout(1500);
  await page.keyboard.press("Control+k"); await page.waitForTimeout(600);
  const open = await page.locator("[role=dialog]:visible").count(); await page.keyboard.press("Escape"); await page.waitForTimeout(500);
  rec(open === 1 && (await page.locator("[role=dialog]:visible").count()) === 0, "dashboard Ctrl+K opens palette, Esc closes", `opened=${open}`);
  for (const p of pages) { const pg = await ctx.newPage(); await explore(pg, `${H}/dashboard/${p}`, `dashboard/${p}`, { max: 8 }); await pg.close(); }
  // order detail
  await page.goto(H + "/dashboard/orders", { waitUntil: "load", timeout: 60000 }); await page.waitForTimeout(1500);
  const ol = await page.locator('a[href^="/dashboard/orders/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => h && h.split("/").length === 4));
  if (ol[0]) await explore(page, H + ol[0], "dashboard/orders/[id]", { max: 12, trig: /refund|cancel|status|ship|mark|confirm|note|transition|process|deliver|add/i });
  await page.goto(H + "/dashboard/products", { waitUntil: "load", timeout: 60000 }); await page.waitForTimeout(1500);
  const pl = await page.locator('a[href^="/dashboard/products/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => h && /\/dashboard\/products\/[\w-]{6,}/.test(h)));
  if (pl[0]) await explore(page, H + pl[0], "dashboard/products/[id]", { max: 10 });
  await browser.close(); }); })().catch((e) => { console.error(e); process.exit(1); });

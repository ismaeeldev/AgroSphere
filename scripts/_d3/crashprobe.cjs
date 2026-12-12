const { chromium, withBrowserLock, ownerLoginApi } = require("./lib.cjs");
const H = "http://d3a.localhost:3300";
(async () => { await withBrowserLock(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ownerLoginApi(ctx, H);
  for (const u of ["/dashboard/orders/returns", "/dashboard/orders/new", "/dashboard/orders/dm_d3a_ord_06", "/dashboard/billing", "/dashboard/pages", "/dashboard/theme", "/dashboard/settings", "/dashboard/products/new"]) {
    const page = await ctx.newPage(); let crashed = false, errs = [];
    page.on("crash", () => { crashed = true; }); page.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));
    const t0 = Date.now();
    await page.goto(H + u, { waitUntil: "load", timeout: 90000 }).catch((e) => errs.push("goto " + String(e).slice(0, 80)));
    await page.waitForTimeout(3000).catch(() => { crashed = true; });
    const mem = crashed ? null : await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) + "MB" : "n/a").catch(() => "n/a");
    console.log(crashed ? "CRASH" : "ok", u, Date.now() - t0 + "ms", "heap", mem, JSON.stringify(errs));
    await page.close().catch(() => {});
  }
  await browser.close(); }); })();

const { chromium, withBrowserLock, ownerLoginApi } = require("./lib.cjs");
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); await ownerLoginApi(ctx, "http://d3a.localhost:3300"); const p = await ctx.newPage();
  for (const i of ["02","03","04","05","06","07","08","10"]) { await p.goto("http://d3a.localhost:3300/dashboard/orders/dm_d3a_ord_" + i, { waitUntil: "load", timeout: 90000 }).catch(() => {}); await p.waitForTimeout(4000);
    console.log(i, (await p.locator("main button:visible").allTextContents()).map((s) => s.trim().replace(/\s+/g, " ").slice(0, 25)).filter(Boolean).join(" | ")); }
  await b.close(); }); })();

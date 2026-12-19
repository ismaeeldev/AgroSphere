const { chromium, withBrowserLock, rec, ownerLoginApi, explore } = require("./lib.cjs");
const H = "http://d3a.localhost:3300";
(async () => { await withBrowserLock(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ownerLoginApi(ctx, H);
  const T = /refund|cancel|status|ship|mark|confirm|note|transition|process|deliver|add|delete|remove|archive|edit|restock|unpublish|actions/i;
  for (const u of (process.env.D3_URLS || "/dashboard/orders/dm_d3a_ord_06,/dashboard/orders/dm_d3a_ord_09,/dashboard/orders/dm_d3a_ord_01,/dashboard/orders/returns").split(",")) { const pg = await ctx.newPage(); await explore(pg, H + u, u, { max: 10, trig: T, ready: 6000 }); await pg.close(); }
  await browser.close(); }); })().catch((e) => { console.error(e); process.exit(1); });

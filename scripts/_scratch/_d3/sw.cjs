const { chromium, withBrowserLock, ownerLoginApi } = require("./lib.cjs");
const H = "http://d3a.localhost:3300";
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1200, height: 800 } });
  await ownerLoginApi(ctx, H); const page = await ctx.newPage();
  await page.goto(H + "/dashboard", { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(4000);
  await page.goto(H + "/", { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(6000);
  await page.goto(H + "/dashboard/orders", { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(3000);
  const info = await page.evaluate(async () => { const regs = await navigator.serviceWorker.getRegistrations(); const out = { regs: regs.map((r) => r.scope + " active=" + !!r.active), caches: {} }; for (const k of await caches.keys()) { const c = await caches.open(k); out.caches[k] = (await c.keys()).map((r) => new URL(r.url).pathname); } return out; });
  console.log(JSON.stringify(info));
  await ctx.setOffline(true);
  await page.goto(H + "/dashboard/orders", { waitUntil: "load", timeout: 30000 }).catch((e) => console.log("offline goto", String(e).slice(0, 60)));
  await page.waitForTimeout(1500);
  console.log("offline body:", (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 160), "| has order #:", /A_ORD|ORD_0/.test(await page.content()));
  await ctx.setOffline(false); await b.close(); }); })();

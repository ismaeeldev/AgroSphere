const { chromium, withBrowserLock } = require("./lib.cjs");
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true })).newPage();
  await page.goto("http://d3a.localhost:3300/products/dm_d3a_bprd_agr-frt-001", { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(5000);
  console.log(JSON.stringify(await page.evaluate(() => { const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]; };
    const bar = [...document.querySelectorAll("div.fixed")].filter((e) => /inset-x-0/.test(e.className) && e.getBoundingClientRect().height > 0).map((e) => ({ c: e.className.slice(0, 40), r: r(e), btn: [...e.querySelectorAll("button,a")].map((x) => x.textContent.trim().slice(0, 14) + r(x)) }));
    const chat = document.querySelector("[aria-label^='Open'][aria-label$='chat']"); return { bar, chat: chat && r(chat) }; })));
  await page.screenshot({ path: process.env.D3_SHOT || "s375b.png" });
  await b.close(); }); })();

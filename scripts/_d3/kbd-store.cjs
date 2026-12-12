const { chromium, withBrowserLock, rec, probe2, active } = require("./lib.cjs");
const HOST = process.env.D3_HOST || "http://demo.localhost:3300";
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    for (const vp of [{ width: 375, height: 800 }, { width: 1400, height: 900 }]) {
      const ctx = await browser.newContext({ viewport: vp });
      const page = await ctx.newPage();
      await page.goto(HOST + "/", { waitUntil: "load", timeout: 60000 }); await page.waitForTimeout(7000); await page.getByRole("button", { name: /Search products/ }).first().waitFor({ timeout: 15000 }).catch(() => {}); await page.getByRole("button", { name: /Open .* chat/ }).first().waitFor({ timeout: 8000 }).catch(() => {});
      const tag = `[${vp.width}px]`;
      const menu = page.getByRole("button", { name: /Open menu/ });
      if (await menu.count() && await menu.first().isVisible()) await probe2(page, `${tag} storefront mobile nav drawer`, menu.first(), { sel: '#storefront-mobile-menu' });
      const search = page.getByRole("button", { name: /Search products/ });
      if (await search.count()) await probe2(page, `${tag} storefront search dialog`, search.first());
      const cart = page.getByRole("button", { name: /^Cart/ }).locator("visible=true");
      if (await cart.count()) await probe2(page, `${tag} storefront cart drawer`, cart.first());
      else rec(true, `${tag} cart drawer`, "no cart button on home");
      const chat = page.getByRole("button", { name: /Open .* chat/ });
      if (await chat.count()) await probe2(page, `${tag} chat widget`, chat.first(), { sel: '[role=dialog][aria-label$="chat"]', modal: false });
      else rec(true, `${tag} chat widget`, "no chat button");
      await ctx.close();
    }
    await browser.close();
  });
})().catch((e) => { console.error(e); process.exit(1); });

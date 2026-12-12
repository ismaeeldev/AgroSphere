const { chromium } = require("playwright");
const { withBrowserLock } = require("C:/Users/User/AppData/Local/Temp/claude/d--WEB-DEV-AgroSphere-FYP/affe8b82-f0df-4ae0-b4a5-4ac19b1d32a8/scratchpad/browserlock.cjs");
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const out = { push: (s) => console.log(s) };
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("http://demo.localhost:3300/", { waitUntil: "load", timeout: 60000 });
    await page.waitForTimeout(1500);
    const active = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.getAttribute("aria-label") || a.tagName + ":" + (a.textContent || "").trim().slice(0, 20)) : null; });
    // search dialog
    await page.getByRole("button", { name: "Search products" }).first().click();
    await page.waitForTimeout(400);
    out.push("search open dialog=" + (await page.locator('[role=dialog][aria-label="Search products"]').count()));
    const seen = new Set();
    for (let i = 0; i < 14; i++) { await page.keyboard.press("Tab"); seen.add(await active()); }
    const insideSearch = await page.evaluate(() => !!document.activeElement.closest('[role=dialog]'));
    out.push("search tab x14 focus still inside dialog=" + insideSearch + " distinct=" + [...seen].join(" | "));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    out.push("search after Esc dialog=" + (await page.locator('[role=dialog][aria-label="Search products"]').count()) + " focus=" + (await active()));
    // mobile menu
    const menuBtn = page.getByRole("button", { name: /Open menu/ });
    if (await menuBtn.count()) {
      await menuBtn.click();
      await page.waitForTimeout(400);
      out.push("menu expanded=" + (await page.getByRole("button", { name: /Close menu/ }).getAttribute("aria-expanded")));
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      out.push("menu after Esc open=" + (await page.getByRole("button", { name: /Close menu/ }).count()) + " focus=" + (await active()));
    }
    // chat widget
    const chat = page.getByRole("button", { name: /Open .* chat/ });
    if (await chat.count()) {
      await chat.first().click();
      await page.waitForTimeout(500);
      out.push("chat dialog=" + (await page.locator("[role=dialog]").count()));
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      out.push("chat after Esc dialog=" + (await page.locator("[role=dialog]").count()) + " focus=" + (await active()));
    } else out.push("no chat button");
    // skip link / h1 count
    out.push("h1 count=" + (await page.locator("h1").count()) + " skiplink=" + (await page.locator('a[href="#main-content"], a[href="#main"]').count()));
    console.log(out.join("\n"));
    await browser.close();
  });
})().catch((e) => { console.error(e); process.exit(1); });

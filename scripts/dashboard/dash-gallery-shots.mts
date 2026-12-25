import { chromium } from "playwright";
const browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"]) for (const w of [1440, 1024, 390]) {
    const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: w, height: 900 } });
    await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
    const page = await ctx.newPage();
    await page.goto("http://demo.localhost:3000/dashboard/_gallery", { timeout: 240000 });
    await page.waitForSelector("text=Buttons", { timeout: 120000 });
    const hs = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    await page.screenshot({ path: `../docs/screenshots/dashboard/gallery/${theme}-${w}.png`, fullPage: true });
    console.log(theme, w, "hscroll", hs);
    await ctx.close();
  }
} finally { await browser.close(); }

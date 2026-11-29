import { chromium } from "playwright";
const base = "http://demo.localhost:3000";
const W = Number(process.argv[2] ?? 1280);
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: W, height: 800 } });
  await ctx.addCookies([{ name: "dash-theme", value: "dark", domain: "demo.localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto(`${base}/dashboard/products`, { timeout: 240000 });
  await page.waitForSelector("[data-testid=theme-switch]", { timeout: 120000 });
  const out = (n: string) => `../docs/screenshots/dashboard/shell/dark-${W}-${n}.png`;
  await page.keyboard.press("Control+k"); await page.waitForTimeout(600);
  await page.screenshot({ path: out("palette") }); await page.keyboard.press("Escape");
  await page.click("[data-testid=theme-switch]"); await page.waitForTimeout(400);
  await page.screenshot({ path: out("thememenu") }); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /notification/i }).first().click().catch(() => {}); await page.waitForTimeout(600);
  await page.screenshot({ path: out("notif") }); await page.keyboard.press("Escape");
  await page.screenshot({ path: out("page") });
} finally { await browser.close(); }

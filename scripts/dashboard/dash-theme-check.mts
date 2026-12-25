import { chromium } from "playwright";
const base = "http://demo.localhost:3000";
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs: string[] = [];
  page.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 200)));
  await page.goto(`${base}/dashboard/settings`, { timeout: 240000 });
  await page.waitForSelector("[data-testid=theme-switch]", { timeout: 120000 });
  const cls = () => page.evaluate(() => document.documentElement.className.includes("dark"));
  console.log("initial dark:", await cls());
  await page.click("[data-testid=theme-switch]");
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  console.log("after pick dark:", await cls(), (await ctx.cookies()).find((c) => c.name === "dash-theme")?.value);
  await page.reload({ timeout: 240000 });
  console.log("after reload dark:", await cls(), "bg", await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
  await page.screenshot({ path: "../docs/screenshots/dashboard/shell/dark-1280.png" });
  console.log("errors", errs);
} finally { await browser.close(); }

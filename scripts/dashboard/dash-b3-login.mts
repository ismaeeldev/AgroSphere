// DEV-ONLY: log in as the pb3 throwaway tenant owner and save storageState (never the demo tenant).
import { chromium } from "playwright";
import { DEMO_PASSWORD } from "../../lib/demo/constants";
const base = "http://pb3.localhost:3000";
const out = "../docs/screenshots/dashboard/.auth-pb3.json";
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/dashboard/login`, { timeout: 240000 });
  await page.fill("#email", "demo@agrosphere.com");
  await page.fill("#password", DEMO_PASSWORD);
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 240000 });
  console.log("landed", page.url());
  await ctx.storageState({ path: out });
} finally { await browser.close(); }

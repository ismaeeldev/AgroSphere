// DEV-ONLY helper for dashboard agents: log in as the demo owner once and save Playwright storageState to
// docs/screenshots/dashboard/.auth.json (gitignored-style local file; contains a session cookie, never commit).
//   npx tsx scripts/dashboard/dash-session.mts
// Then in a script: browser.newContext({ storageState: ".../.auth.json" }) and add cookie dash-theme=dark|light|system for theme.
import { chromium } from "playwright";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { DEMO_PASSWORD } from "../../lib/demo/constants";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const out = process.env.DASH_AUTH ?? "../docs/screenshots/dashboard/.auth.json";
mkdirSync("../docs/screenshots/dashboard", { recursive: true });
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/dashboard/login`, { timeout: 180000 });
  await page.fill("#email", "demo@agrosphere.com");
  await page.fill("#password", DEMO_PASSWORD);
  await page.keyboard.press("Enter");
  const code = page.locator("input[autocomplete='one-time-code'], #code, #totp").first();
  if (await code.waitFor({ timeout: 60000 }).then(() => true).catch(() => false)) {
    await code.fill(execSync("npx tsx scripts/dev/dev-demo-totp.mts").toString().trim());
    await page.keyboard.press("Enter");
  }
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 120000 });
  await ctx.storageState({ path: out });
  console.log("saved", out);
} finally { await browser.close(); }

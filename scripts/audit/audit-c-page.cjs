// DEV-ONLY (audit C): ONE page per browser launch. usage: node scripts/audit/audit-c-page.cjs /dashboard/finance [grep-regex]
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const path = require("path");
const os = require("os");
const base = "http://aucc1.localhost:3300";
const out = path.join(__dirname, "../../../docs/audit-evidence/C");
const state = path.join(os.tmpdir(), "audit-c-state.json");
const p = "/" + (process.argv[2] || "dashboard").replace(/^[/]+/, "").replace(/^.*Git[/]/, "");
const re = process.argv[3] ? new RegExp(process.argv[3], "i") : null;
withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    for (const [label, vp] of [["d", { width: 1440, height: 900 }], ["m", { width: 390, height: 844 }]]) {
      const ctx = await browser.newContext({ viewport: vp, storageState: fs.existsSync(state) ? state : undefined });
      const page = await ctx.newPage();
      page.setDefaultTimeout(120000);
      const errs = [];
      page.on("pageerror", (e) => errs.push(String(e).slice(0, 150)));
      await page.goto(base + p, { waitUntil: "load", timeout: 240000 });
      if (page.url().includes("/login")) {
        await page.fill("#email", "demo@agrosphere.com");
        await page.fill("#password", "AgroDemo2026!");
        await page.keyboard.press("Enter");
        await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 180000 });
        await ctx.storageState({ path: state });
        await page.goto(base + p, { waitUntil: "load", timeout: 240000 });
      }
      await page.waitForTimeout(2500);
      await page.waitForFunction(() => !document.querySelector("[aria-busy=true], .animate-pulse"), null, { timeout: 60000 }).catch(() => {});
      const name = p.replace(/\W+/g, "-").replace(/^-|-$/g, "");
      await page.screenshot({ path: path.join(out, `r3-${label}-${name}.png`), fullPage: true }).catch(() => {});
      const txt = (await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ");
      const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      console.log(label, "url:", page.url().replace(base, ""), "overflowPx:", ov, "pageerrors:", JSON.stringify(errs.slice(0, 3)));
      if (label === "d") {
        console.log("  text:", txt.slice(0, 350));
        if (re) console.log("  match:", (txt.match(re) || ["NONE"])[0]);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}).catch((e) => { console.error(String(e).slice(0, 300)); process.exit(1); });

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chromium } from "playwright";
const require = createRequire(import.meta.url);
const { withBrowserLock } = require("C:/Users/User/AppData/Local/Temp/claude/d--WEB-DEV-AgroSphere-FYP/affe8b82-f0df-4ae0-b4a5-4ac19b1d32a8/scratchpad/browserlock.cjs");
// D-013: at 375px Esc on the search dialog dropped focus on <body> (the ref pointed at the hidden desktop trigger). Runs against a live
// server (default demo tenant on :3300); skipped when it is down. Behaviour check, real Chromium.
const base = process.env.E_BASE ?? "http://demo.localhost:3300";
const up = await fetch("http://localhost:3300/api/health").then((r) => r.ok, () => false);
if (!up) { console.log("audit-e-search-focus-return-mobile SKIPPED (no server)"); process.exit(0); }
await withBrowserLock(async () => {
  const b = await chromium.launch();
  try {
    for (const w of [375, 1400]) {
      const page = await (await b.newContext({ viewport: { width: w, height: 800 } })).newPage();
      await page.goto(base + "/", { waitUntil: "load", timeout: 120000 }); await page.waitForTimeout(3000);
      const t = page.locator("button[aria-label='Search products']:visible").first();
      await t.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
      await page.keyboard.press("Escape"); await page.waitForTimeout(800);
      const lbl = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
      assert.equal(lbl, "Search products", `focus returns to the visible search trigger at ${w}px, got ${lbl}`);
    }
  } finally { await b.close(); }
});
console.log("audit-e-search-focus-return-mobile OK");

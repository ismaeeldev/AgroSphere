// Storefront CLS probe. Usage: node scripts/storefront/storefront-cls.cjs <baseUrl e.g. http://demo.localhost:3300> [--out f.json] [--only /a,/b] [--widths 1440,390]
// Measures layout-shift entries per page x width: load, font settle, full scroll, then every interactive
// disclosure (aria-expanded buttons, <summary>, tabs, switches, carousel controls). Needs the prod server on :3300.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const BASE = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "http://localhost:3300";
const outIdx = process.argv.indexOf("--out");
const OUT = outIdx > 0 ? process.argv[outIdx + 1] : null;
const onlyIdx = process.argv.indexOf("--only");
const ONLY = onlyIdx > 0 ? process.argv[onlyIdx + 1].split(",") : null;
const wIdx = process.argv.indexOf("--widths");
const PAGES_ALL = ["/", "/products", "@product", "/bundles", "/case-studies", "/precision-dose", "/our-story", "/cart", "/login", "/signup", "/returns", "/nearby-help", "/diagnose", "/chatbot", "/forgot-password", "/no-such-page"];
let PAGES = ONLY || PAGES_ALL;
const WIDTHS = wIdx > 0 ? process.argv[wIdx + 1].split(",").map(Number) : [1440, 1024, 768, 390];
const THRESH = 0.001;

const INIT = `(() => { window.__cls = { total: 0, entries: [] };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue;
    window.__cls.total += e.value; window.__cls.entries.push({ v: +e.value.toFixed(5), t: Math.round(e.startTime),
      src: (e.sources || []).slice(0, 3).map((s) => (s.node && (s.node.id ? '#' + s.node.id : s.node.nodeName + '.' + String(s.node.className || '').toString().slice(0, 40))) || '?') }); } })
    .observe({ type: 'layout-shift', buffered: true }); })();`;

async function snap(page) { return page.evaluate(() => JSON.parse(JSON.stringify(window.__cls))); }

(async () => {
  const results = [];
  try { const html = await (await fetch(BASE + "/products")).text(); const m = html.match(new RegExp("/products/[A-Za-z0-9_-]+")); PAGES = PAGES.map((x) => (x === "@product" ? (m ? m[0] : "/products") : x)); } catch {}
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    for (const w of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 800 : 900 }, hasTouch: w < 600 });
      await ctx.addInitScript(INIT);
      for (const path of PAGES) {
        const page = await ctx.newPage();
        const row = { path, width: w, load: 0, scroll: 0, interactions: [], errors: [] };
        page.on("pageerror", (e) => row.errors.push(String(e).slice(0, 120)));
        try {
          await page.goto(BASE + path, { waitUntil: "load", timeout: 45000 });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(1500);
          let s = await snap(page); row.load = s.total; row.loadEntries = s.entries;
          // scroll through
          const h = await page.evaluate(() => document.documentElement.scrollHeight);
          for (let y = 0; y < h; y += 350) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await page.waitForTimeout(90); }
          await page.waitForTimeout(600);
          s = await snap(page); row.scroll = +(s.total - row.load).toFixed(5); row.scrollEntries = s.entries.slice(row.loadEntries.length);
          await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
          // interactions
          const sel = '[aria-expanded], summary, [role=tab], [role=switch], [aria-haspopup], button[aria-label*="next" i], button[aria-label*="prev" i], button[aria-controls]';
          const n = Math.min(await page.locator(sel).count(), 40);
          for (let i = 0; i < n; i++) {
            const el = page.locator(sel).nth(i);
            if (!(await el.isVisible().catch(() => false))) continue;
            const label = ((await el.innerText().catch(() => "")) || (await el.getAttribute("aria-label")) || "").trim().slice(0, 30);
            const before = (await snap(page)).total;
            await el.scrollIntoViewIfNeeded().catch(() => {});
            await page.waitForTimeout(150);
            const b2 = (await snap(page)).total;
            await el.click({ timeout: 2000, trial: false }).catch(() => {});
            await page.waitForTimeout(500);
            await el.click({ timeout: 2000 }).catch(() => {});
            await page.waitForTimeout(400);
            await page.keyboard.press("Escape");
            const after = (await snap(page)).total;
            if (after - b2 > 0) row.interactions.push({ label, shift: +(after - b2).toFixed(5) });
          }
          // resize
          const b3 = (await snap(page)).total;
          await page.setViewportSize({ width: w + 120, height: 900 }); await page.waitForTimeout(500);
          await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(500);
          row.resize = +((await snap(page)).total - b3).toFixed(5);
          row.total = (await snap(page)).total;
        } catch (e) { row.errors.push("FAIL " + String(e).slice(0, 150)); }
        results.push(row);
        const bad = row.total > THRESH || row.errors.length;
        console.log((bad ? "!! " : "ok ") + w + " " + path + " total=" + (row.total ?? "n/a").toString().slice(0, 8) + " load=" + row.load.toFixed(4) + " scroll=" + row.scroll + " inter=" + row.interactions.length + (row.errors.length ? " ERR " + row.errors[0] : ""));
        await page.close();
      }
      await ctx.close();
    }
    await browser.close();
  });
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
  const bad = results.filter((r) => r.total > THRESH);
  console.log(`\n${results.length} runs, ${bad.length} over ${THRESH}`);
  process.exit(bad.length ? 1 : 0);
})();

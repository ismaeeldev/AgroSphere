// Screenshots + overflow/CLS probe for non-home marketing pages. BASE=http://localhost:3300 node scripts/marketing/shoot-marketing-pages.cjs
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs"), path = require("path");
const BASE = process.env.BASE || "http://localhost:3300";
const OUT = path.resolve(__dirname, "../../../docs/marketing-shots/pages");
fs.mkdirSync(OUT, { recursive: true });
const PAGES = ["features", "pricing", "about", "contact", "get-started", "faq", "changelog", "security", "status", "privacy", "terms", "dpa", "demo", "integrations", "no-such-page"];
const WIDTHS = [1440, 1280, 1024, 768, 390, 320];
withBrowserLock(async () => {
  const b = await chromium.launch();
  const report = [];
  for (const w of [...WIDTHS, 2560]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
    const p = await ctx.newPage();
    await p.addInitScript(() => { window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); });
    for (const pg of PAGES) {
      await p.goto(`${BASE}/${pg}`, { waitUntil: "load" }).catch(() => {});
      await p.waitForTimeout(900); console.log("shot", pg, w);
      await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
      await p.waitForTimeout(400);
      const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cls: +window.__cls.toFixed(4), h1: document.querySelectorAll("h1").length }));
      report.push(`${pg}@${w} overflow=${m.over} cls=${m.cls} h1=${m.h1}`);
      await p.screenshot({ path: path.join(OUT, `${pg}-${w}.png`), fullPage: w >= 1024 ? false : true }).catch(() => {});
    }
    await ctx.close();
  }
  // forced colors + print for legal
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, forcedColors: "active" });
  const p = await ctx.newPage();
  for (const pg of ["pricing", "contact", "faq"]) { await p.goto(`${BASE}/${pg}`); await p.waitForTimeout(700); await p.screenshot({ path: path.join(OUT, `${pg}-forced-colors.png`) }); }
  await p.emulateMedia({ media: "print" });
  for (const pg of ["privacy", "terms", "dpa"]) { await p.goto(`${BASE}/${pg}`); await p.waitForTimeout(500); await p.screenshot({ path: path.join(OUT, `${pg}-print.png`) }); }
  await b.close();
  fs.writeFileSync(path.join(OUT, "report.txt"), report.join("\n"));
  console.log(report.filter((r) => !/overflow=0 /.test(r) || !/cls=0(\.0\d*)? /.test(r) || !/h1=1/.test(r)).join("\n") || "clean");
}).catch((e) => { console.error(e); process.exit(1); });

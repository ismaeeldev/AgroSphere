// One page per launch; axe + keyboard Tab-reachability + 320px horizontal-scroll check. Usage: node scripts/audit/audit-r-axe.cjs <url>
const { chromium } = require("playwright"); const { withBrowserLock } = require("../dev/browserlock.cjs"); const fs = require("fs");
const url = process.argv[2];
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await p.goto(url, { waitUntil: "load", timeout: 120000 });
  await p.addScriptTag({ content: fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8") });
  const r = await p.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] }));
  const tabs = []; for (let i = 0; i < 25; i++) { await p.keyboard.press("Tab"); tabs.push(await p.evaluate(() => { const e = document.activeElement; return e ? (e.tagName + ":" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 30)) : ""; })); }
  await p.setViewportSize({ width: 320, height: 700 });
  const hs = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  console.log(JSON.stringify({ url, violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, ex: v.nodes[0].target.join(" ").slice(0, 80) })), tabOrder: tabs.slice(0, 10), hscroll320: hs }));
  await b.close(); }); })().catch((e) => { console.error("ERR", e.message); process.exit(1); });

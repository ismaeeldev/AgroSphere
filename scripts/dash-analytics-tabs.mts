// DEV-ONLY: click through the Analytics tabs and screenshot each (light/dark, 1280 and 390).
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
const out = "../docs/screenshots/dashboard/analytics";
mkdirSync(out, { recursive: true });
const axeSrc = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const b = await chromium.launch();
try {
  for (const theme of ["light"]) for (const w of [390]) {
    const ctx = await b.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: w, height: 900 }, reducedMotion: "reduce" });
    await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
    const p = await ctx.newPage();
    await p.goto("http://demo.localhost:3000/dashboard/analytics", { waitUntil: "load", timeout: 240000 });
    await p.waitForTimeout(4000);
    for (const [name, slug] of [["Lifetime value", "clv"], ["Product trend", "trend"], ["Diagnosis funnel", "funnel"]]) {
      await p.getByRole("tab", { name }).click();
      await p.waitForTimeout(4000);
      await p.addScriptTag({ content: axeSrc }).catch(() => {});
      const axe = await p.evaluate(`axe.run().then(function(r){return r.violations.filter(function(v){return v.id!=="label-content-name-mismatch"}).map(function(v){return v.id+"x"+v.nodes.length+" "+v.nodes.map(function(n){return n.html.slice(0,160)}).join("|")})})`);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      await p.screenshot({ path: `${out}/${theme}-${w}-${slug}.png`, fullPage: false });
      console.log(JSON.stringify({ theme, w, slug, overflow, axe }));
    }
    await ctx.close();
  }
} finally { await b.close(); }

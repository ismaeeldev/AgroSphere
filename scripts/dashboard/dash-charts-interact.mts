// DEV-ONLY: chart interaction checks on /dashboard/_gallery (legend toggle, keyboard, table equals tooltip, reduced motion, count-up).
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const out = "../docs/screenshots/dashboard/gallery-charts";
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
try {
  for (const theme of ["light", "dark"]) {
    const ctx = await b.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: 1280, height: 900 } });
    await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
    const p = await ctx.newPage();
    await p.goto(base + "/dashboard/_gallery", { waitUntil: "load", timeout: 240000 });
    await p.waitForTimeout(5000);
    const sec = p.locator("section", { has: p.getByRole("heading", { name: "Line, area and bar charts" }) });
    await sec.scrollIntoViewIfNeeded();
    await p.waitForTimeout(2500);
    await sec.screenshot({ path: `${out}/${theme}-charts.png` });
    const line = sec.locator("[role=group]").first();
    // legend toggle
    const legend = sec.getByRole("button", { name: "Refunds", exact: true }).first();
    const before = await legend.getAttribute("aria-pressed");
    await legend.click();
    const after = await legend.getAttribute("aria-pressed");
    // keyboard: focus chart region, arrows
    await line.focus().catch(() => {});
    await line.locator("svg.recharts-surface").first().focus();
    for (let i = 0; i < 3; i++) await p.keyboard.press("ArrowRight");
    await p.waitForTimeout(300);
    const tip = await p.locator(".recharts-tooltip-wrapper").first().innerText().catch(() => "");
    // table view equals: toggle first chart to table; compare the 14 revenue values with the source constants
    await sec.getByRole("button", { name: /view as table/i }).first().click();
    const cells = await sec.locator("table").first().locator("tbody tr td:nth-child(2)").allInnerTexts();
    const expected = [12400, 18800, 9600, 22100, 30500, 27800, 15200, 19900, 24300, 28100, 33400, 21700, 26800, 12900].map((c) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    console.log(JSON.stringify({ theme, legendBefore: before, legendAfter: after, kbTooltip: tip.replace(/\s+/g, " ").slice(0, 100), tableRows: cells.length, tableEqualsData: JSON.stringify(cells) === JSON.stringify(expected) }));
    const kpi = p.getByRole("group", { name: "Revenue", exact: true }).first();
    await kpi.scrollIntoViewIfNeeded();
    await kpi.screenshot({ path: `${out}/${theme}-kpi.png` });
    // reduced motion: KPI value must be final immediately and charts must not animate
    const rctx = await b.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
    await rctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
    const rp = await rctx.newPage();
    await rp.goto(base + "/dashboard/_gallery", { waitUntil: "load", timeout: 240000 });
    const txt = await rp.getByRole("group", { name: "Revenue", exact: true }).first().locator("p.font-heading").first().innerText();
    console.log(JSON.stringify({ theme, reducedMotionKpiText: txt.replace(/\s+/g, " ") }));
    await rctx.close();
    await ctx.close();
  }
} finally { await b.close(); }

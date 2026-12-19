/* eslint-disable @typescript-eslint/no-explicit-any */
// Shell behaviour checks on the live dev server (gallery route). Run: npx tsx scripts/dashboard/dash-shell-verify.mts
// Covers: collapsed-sidebar tooltips + key toggle, mobile drawer (open, axe, Esc, focus return), forced-colors and ~200% zoom spot checks,
// tenant brand colours (non-default primary) contrast in both themes via the real buildDashboardThemeCss output.
import fs from "node:fs";
import { chromium, type Browser } from "playwright";
import { buildDashboardThemeCss } from "../../lib/theme/dashboard-theme";
const axeSrc = fs.readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const dir = "../docs/screenshots/dashboard/shell/verify";
fs.mkdirSync(dir, { recursive: true });
const URL = "http://demo.localhost:3000/dashboard/_gallery";
const browser: Browser = await chromium.launch();
async function open(theme: string, w: number, h = 900, extra?: { forcedColors?: "active" }) {
  const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: w, height: h }, ...(extra?.forcedColors ? { forcedColors: "active" } : {}) });
  await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto(URL, { timeout: 240000 });
  for (let i = 0; i < 4 && !(await page.getByRole("heading", { name: "UI gallery" }).isVisible({ timeout: 30000 }).catch(() => false)); i++) await page.reload({ timeout: 240000 });
  return { ctx, page };
}
const axe = (page: import("playwright").Page, rules?: string[]) => page.evaluate(async ({ src, rules }) => {
  (0, eval)(src);
  const r = await (window as any).axe.run(document, rules ? { runOnly: rules } : { runOnly: ["wcag2a", "wcag2aa", "wcag22aa"] });
  return r.violations.map((v: any) => `${v.id}:${v.nodes.length}:${v.nodes.slice(0, 2).map((n: any) => n.target.join(" ")).join("|")}`);
}, { src: axeSrc, rules });
const out: Record<string, unknown> = {};
try {
  // 1. Collapsed sidebar (1280, dark): "[" toggles, tooltip on hover and keyboard focus.
  {
    const { ctx, page } = await open("dark", 1280);
    await page.keyboard.press("[");
    await page.waitForTimeout(600);
    const collapsed = await page.locator("#app-sidebar").getAttribute("data-collapsed");
    const item = page.locator("#app-sidebar a.sh-item").nth(2);
    await item.hover(); await page.waitForTimeout(700);
    const tipHover = await page.getByRole("tooltip").count();
    await page.screenshot({ path: `${dir}/collapsed-tooltip-dark-1280.png`, clip: { x: 0, y: 0, width: 420, height: 400 } });
    await page.mouse.move(700, 400);
    await item.focus(); await page.waitForTimeout(700);
    const tipFocus = await page.getByRole("tooltip").count();
    const active = await page.locator("#app-sidebar a[aria-current=page]").count();
    out.collapsed = { state: collapsed, tooltipOnHover: tipHover > 0, tooltipOnFocus: tipFocus > 0, axe: await axe(page) };
    await page.keyboard.press("["); await page.waitForTimeout(500);
    out.collapsed = { ...(out.collapsed as object), reExpanded: await page.locator("#app-sidebar").getAttribute("data-collapsed"), activeItemsInNav: active };
    await ctx.close();
  }
  // 2. Mobile drawer (390, light + dark).
  for (const theme of ["light", "dark"]) {
    const { ctx, page } = await open(theme, 390, 844);
    const btn = page.getByRole("button", { name: "Open navigation menu" });
    await btn.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
    await page.screenshot({ path: `${dir}/drawer-${theme}-390.png` });
    const dlg = await page.getByRole("dialog").count();
    const v = await axe(page);
    const touch = await page.evaluate(() => [...document.querySelectorAll(".sh-drawer a, .sh-drawer button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44) && !(e as HTMLElement).className.includes("sh-glabel"); }).slice(0, 5).map((e) => `${e.textContent?.trim().slice(0, 20)}:${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
    await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    const back = await btn.evaluate((el) => el === document.activeElement);
    out[`drawer-${theme}`] = { dialog: dlg, axe: v, smallTargets: touch, focusReturned: back };
    await ctx.close();
  }
  // 3. Forced colors + 200% zoom approximation (640 css px wide = 1280 at 200%).
  {
    const { ctx, page } = await open("light", 1280, 800, { forcedColors: "active" });
    await page.screenshot({ path: `${dir}/forced-colors-1280.png` });
    out.forcedColors = { hscroll: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth) };
    await ctx.close();
    const z = await open("light", 640, 450);
    await z.page.screenshot({ path: `${dir}/zoom200-light.png` });
    out.zoom200 = { hscroll: await z.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), axe: await axe(z.page, ["wcag2aa"]) };
    await z.ctx.close();
  }
  // 4. Tenant brand colours (non-default primary), real CSS from buildDashboardThemeCss, injected via adoptedStyleSheets (CSP-safe).
  const brands: Record<string, string> = { orange: "#ff6a00", blue: "#1d4ed8", violet: "#7c3aed", yellow: "#f5d90a", navy: "#0f172a", mint: "#2dd4bf" };
  out.brand = {};
  for (const theme of ["dark", "light"]) {
    const { ctx, page } = await open(theme, 1280);
    for (const [name, hex] of Object.entries(brands)) {
      const css = buildDashboardThemeCss({ hasRow: false, primaryColor: hex } as never, { primaryColor: hex, secondaryColor: null, accentColor: null });
      await page.evaluate((c) => { const s = new CSSStyleSheet(); s.replaceSync(c!); document.adoptedStyleSheets = [s]; }, css);
      await page.waitForTimeout(250);
      const v = await axe(page, ["color-contrast"]);
      if (name === "yellow" || name === "navy") await page.screenshot({ path: `${dir}/brand-${name}-${theme}-1280.png`, clip: { x: 0, y: 0, width: 1280, height: 520 } });
      (out.brand as Record<string, unknown>)[`${theme}/${name}`] = v;
    }
    await ctx.close();
  }
  console.log(JSON.stringify(out, null, 1));
} finally { await browser.close(); }

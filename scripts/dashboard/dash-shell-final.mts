/* eslint-disable @typescript-eslint/no-explicit-any */
// SHELL final pass live checks. Run: MSYS_NO_PATHCONV=1 npx tsx scripts/dashboard/dash-shell-final.mts [combo|theme|forced|rtl|motion|crumbs|heading]
import fs from "node:fs";
import { chromium } from "playwright";
const dir = "../docs/screenshots/dashboard/shell/final";
fs.mkdirSync(dir, { recursive: true });
const only = process.argv.slice(2);
const want = (k: string) => only.length === 0 || only.includes(k);
const B = "http://demo.localhost:3000";
const browser = await chromium.launch();
const out: Record<string, unknown> = {};
async function open(path: string, o: { theme?: string; W?: number; forced?: boolean; reduce?: boolean; auth?: boolean } = {}) {
  const ctx = await browser.newContext({ ...(o.auth === false ? {} : { storageState: "../docs/screenshots/dashboard/.auth.json" }), viewport: { width: o.W ?? 1440, height: 900 }, forcedColors: o.forced ? "active" : "none", reducedMotion: o.reduce ? "reduce" : "no-preference" });
  await ctx.addCookies([{ name: "dash-theme", value: o.theme ?? "light", domain: "demo.localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto(B + path, { timeout: 240000 });
  for (let i = 0; i < 3 && !(await page.locator("main, form").first().isVisible({ timeout: 40000 }).catch(() => false)); i++) await page.reload({ timeout: 240000 });
  return { ctx, page };
}
try {
  if (want("combo")) {
    const { ctx, page } = await open("/dashboard/products/new");
    const c = page.getByRole("combobox").first();
    await c.waitFor({ timeout: 120000 });
    const label = await c.evaluate((e) => (e as HTMLInputElement).labels?.[0]?.textContent ?? e.getAttribute("aria-label"));
    await c.click();
    const list = page.getByRole("listbox");
    await list.waitFor({ timeout: 5000 });
    const info = await list.evaluate((el) => ({ parentIsBody: el.parentElement === document.body, rect: el.getBoundingClientRect().toJSON() }));
    out.comboOnClick = { label, expanded: await c.getAttribute("aria-expanded"), options: await list.getByRole("option").count(), ...info };
    await page.screenshot({ path: `${dir}/combobox-open.png` });
    await page.keyboard.press("Escape");
    out.comboEscClosed = (await c.getAttribute("aria-expanded")) === "false";
    await c.evaluate((e) => (e as HTMLElement).blur());
    await page.keyboard.press("Tab");
    await c.focus();
    out.comboOnFocus = await c.getAttribute("aria-expanded");
    const first = list.getByRole("option").first();
    const txt = await first.innerText();
    await first.click();
    out.comboPick = { txt: txt.trim(), value: await c.inputValue(), closed: (await c.getAttribute("aria-expanded")) === "false" };
    await ctx.close();
  }
  if (want("theme")) {
    for (const [p, th] of [["/forgot-password?from=dashboard", "dark"], ["/forgot-password", "dark"], ["/reset-password?token=" + "a".repeat(64), "dark"], ["/forgot-password?from=dashboard", "light"]] as const) {
      const { ctx, page } = await open(p, { theme: th, auth: false });
      await page.waitForTimeout(800);
      out[`theme ${p.slice(0, 40)} cookie=${th}`] = await page.evaluate(() => ({ dark: document.documentElement.classList.contains("dark"), bg: getComputedStyle(document.querySelector("[data-auth]") ?? document.body).backgroundColor }));
      if (p.includes("from=dashboard") && th === "dark") await page.screenshot({ path: `${dir}/forgot-dark.png` });
      await ctx.close();
    }
  }
  if (want("forced")) {
    const { ctx, page } = await open("/dashboard/_gallery", { forced: true });
    await page.getByRole("switch", { name: "Switch", exact: true }).waitFor({ timeout: 120000 });
    const sw = async (name: string) => page.getByRole("switch", { name, exact: true }).evaluate((e) => { const cs = getComputedStyle(e); const t = getComputedStyle(e.firstElementChild!); return { bg: cs.backgroundColor, border: cs.borderTopColor, bw: cs.borderTopWidth, thumb: t.backgroundColor }; });
    out.forcedSwitch = { off: await sw("Switch"), on: await sw("Switch on") };
    await page.getByRole("switch", { name: "Switch", exact: true }).scrollIntoViewIfNeeded();
    await page.getByRole("switch", { name: "Switch", exact: true }).locator("xpath=ancestor::section[1]").screenshot({ path: `${dir}/forced-switch.png` });
    await page.keyboard.press("Tab");
    out.forcedFocusRing = await page.evaluate(() => { const e = document.activeElement as HTMLElement; const cs = getComputedStyle(e); return { tag: e.tagName, outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` }; });
    out.forcedChip = await page.evaluate(() => { const b = document.querySelector("[data-slot=badge]") as HTMLElement | null; const s = document.querySelector("[class*=rounded-full][class*=border]") as HTMLElement | null; return { badge: b && getComputedStyle(b).borderTopWidth + " " + getComputedStyle(b).borderTopColor, status: s && getComputedStyle(s).borderTopWidth }; });
    await page.getByRole("heading", { name: "Charts" }).first().scrollIntoViewIfNeeded().catch(() => {});
    await page.screenshot({ path: `${dir}/forced-gallery-charts.png` });
    out.forcedChartMarks = await page.evaluate(() => { const els = [...document.querySelectorAll("svg [fill], svg [stroke]")].slice(0, 400); const fills = new Set(els.map((e) => getComputedStyle(e).fill + "|" + getComputedStyle(e).stroke)); return { marks: els.length, distinctPaints: fills.size, sample: [...fills].slice(0, 6) }; });
    await ctx.close();
  }
  if (want("rtl")) {
    for (const [path, name] of [["/dashboard/_gallery", "gallery"], ["/dashboard", "shell"]] as const) for (const W of [1440, 390]) {
      const { ctx, page } = await open(path, { W });
      await page.evaluate(() => { document.documentElement.dir = "rtl"; });
      await page.waitForTimeout(1200);
      const hs = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      const ov = await page.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1) && !e.closest("[class*=overflow]"); }).slice(0, 5).map((e) => e.tagName + "." + String(e.className).slice(0, 50)));
      out[`rtl ${name} ${W}`] = { hscroll: hs, offscreen: ov, sidebarLeft: await page.evaluate(() => { const s = document.querySelector("aside, [data-sidebar]") as HTMLElement | null; return s ? Math.round(s.getBoundingClientRect().left) : null; }) };
      await page.screenshot({ path: `${dir}/rtl-${name}-${W}.png` });
      await ctx.close();
    }
  }
  if (want("motion")) {
    for (const [path, name] of [["/dashboard/_gallery", "gallery"], ["/dashboard", "shell"]] as const) for (const reduce of [false, true]) {
      const { ctx, page } = await open(path, { reduce });
      await page.waitForTimeout(600);
      await page.getByRole("button", { name: /Colour theme/ }).first().hover().catch(() => {});
      out[`motion ${name} reduce=${reduce}`] = await page.evaluate(() => {
        const run = document.getAnimations().filter((a) => a.playState === "running" && Number(a.effect?.getComputedTiming().duration ?? 0) > 50);
        return { media: matchMedia("(prefers-reduced-motion: reduce)").matches, durFast: getComputedStyle(document.documentElement).getPropertyValue("--dur-fast").trim(), runningCount: run.length, running: run.map((a) => `${(a as any).animationName ?? (a as any).transitionProperty}@${(a.effect as any)?.target?.tagName}.${String((a.effect as any)?.target?.className).slice(0, 30)}`).slice(0, 12), slowTransitions: [...document.querySelectorAll("*")].filter((e) => { const d = getComputedStyle(e).transitionDuration.split(",").map(parseFloat); return Math.max(...d) > 0.05; }).length };
      });
      await ctx.close();
    }
  }
  if (want("crumbs")) {
    const { ctx, page } = await open("/dashboard/products");
    const href = await page.locator("a[href*='/dashboard/products/'][href$='/edit']").first().getAttribute("href", { timeout: 60000 }).catch(() => null);
    const paths = [href ?? "/dashboard/products/new", "/dashboard/settings/branding", "/dashboard/settings/content", "/dashboard/settings/support", "/dashboard/products/new"];
    for (const p of paths) { await page.goto(B + p, { timeout: 240000 }); await page.waitForTimeout(2500); out[`crumb ${p.replace(/[a-z0-9]{20,}/, "<id>")}`] = { crumb: await page.locator("nav[aria-label=Breadcrumb] li, nav[aria-label=breadcrumb] li").allInnerTexts().catch(() => []), h1: await page.locator("h1").first().innerText().catch(() => null) }; }
    await ctx.close();
  }
  if (want("heading")) {
    const { ctx, page } = await open("/dashboard/billing");
    await page.waitForTimeout(2000);
    out.headingTracking = await page.evaluate(() => [...document.querySelectorAll("h1,h2,h3,h4")].map((h) => `${h.tagName} ${getComputedStyle(h).fontSize} ls=${getComputedStyle(h).letterSpacing} "${(h.textContent ?? "").slice(0, 24)}"`).slice(0, 10));
    await ctx.close();
  }
} finally { await browser.close(); console.log(JSON.stringify(out, null, 1)); }

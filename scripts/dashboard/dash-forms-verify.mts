/* eslint-disable @typescript-eslint/no-explicit-any */
// Form kit verification on the gallery: axe, hscroll, 44px targets, keyboard paths, file drop, submit focus.
// Run: npx tsx scripts/dashboard/dash-forms-verify.mts   (Git Bash: MSYS_NO_PATHCONV=1)
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";
const dir = "../docs/screenshots/dashboard/shell/forms";
fs.mkdirSync(dir, { recursive: true });
const axeSrc = fs.readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const out: Record<string, unknown> = {};
const browser = await chromium.launch();

async function axeNow(page: Page, scope = "main") {
  await page.evaluate(axeSrc);
  return page.evaluate(async (s) => (await (window as any).axe.run(document.querySelector(s) ?? document, { runOnly: ["wcag2a", "wcag2aa", "wcag22aa"] })).violations.map((v: any) => `${v.id}:${v.nodes.slice(0, 3).map((n: any) => n.target.join(" ")).join("|")}`), scope);
}
async function open(theme: string, W: number, extra: any = {}) {
  const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: W, height: 900 }, ...extra });
  await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto("http://demo.localhost:3000/dashboard/_gallery", { timeout: 240000 });
  for (let i = 0; i < 4 && !(await page.getByText("Form kit").first().isVisible({ timeout: 30000 }).catch(() => false)); i++) await page.reload({ timeout: 240000 });
  return { ctx, page };
}
const sec = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "Form kit" }) });

try {
  // 1. Sweep: axe + hscroll + touch targets + screenshots
  for (const theme of ["light", "dark"]) for (const W of [1440, 1024, 390]) {
    const { ctx, page } = await open(theme, W);
    const s = sec(page);
    await s.scrollIntoViewIfNeeded();
    const hscroll = await page.evaluate(() => { const m = document.querySelector("main")!; return document.documentElement.scrollWidth > document.documentElement.clientWidth || m.scrollWidth > m.clientWidth; });
    const small = W <= 390 ? await s.evaluate((el) => [...el.querySelectorAll("input:not(.sr-only),button,select,textarea,[role=switch],[role=checkbox],label")].filter((n) => { const r = n.getBoundingClientRect(); const cs = getComputedStyle(n); return r.width > 0 && cs.visibility !== "hidden" && (n.tagName !== "LABEL" || n.querySelector("input,[role=checkbox],[role=switch]")) && (r.height < 43.5) && !(n as HTMLElement).closest("[aria-hidden=true]"); }).map((n) => `${n.tagName}.${(n.getAttribute("aria-label") ?? n.textContent ?? "").slice(0, 24)} ${Math.round(n.getBoundingClientRect().width)}x${Math.round(n.getBoundingClientRect().height)}`)) : [];
    await s.screenshot({ path: `${dir}/${theme}-${W}.png` });
    out[`sweep ${theme} ${W}`] = { hscroll, axe: await axeNow(page, "main"), smallTargets: small };
    await ctx.close();
  }

  // 2. Keyboard + behaviour (light, 1440)
  const { ctx, page } = await open("light", 1440);
  const k: Record<string, unknown> = {};
  const s = sec(page);
  await s.scrollIntoViewIfNeeded();
  const combo = s.getByRole("combobox", { name: "Combobox", exact: true });
  await combo.focus();
  await page.keyboard.press("Control+a"); await page.keyboard.type("ma");
  const ad = await combo.getAttribute("aria-activedescendant");
  k.comboOpenOnType = { expanded: await combo.getAttribute("aria-expanded"), activedescendant: !!ad, options: await page.getByRole("option").count() };
  await page.keyboard.press("Enter");
  k.comboEnterPicks = { value: await combo.inputValue(), expanded: await combo.getAttribute("aria-expanded") };
  await page.keyboard.press("ArrowDown");
  k.comboArrowOpens = await combo.getAttribute("aria-expanded");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
  const a2 = await combo.getAttribute("aria-activedescendant");
  k.comboActiveText = a2 ? await page.locator(`[id="${a2}"]`).innerText() : null;
  await page.keyboard.press("Escape");
  k.comboEscape = { expanded: await combo.getAttribute("aria-expanded"), focused: await combo.evaluate((e) => e === document.activeElement), valueKept: await combo.inputValue() };
  // disabled option skipped: Cotton must never be active
  await combo.fill(""); await page.keyboard.press("ArrowDown");
  const texts: string[] = [];
  for (let i = 0; i < 8; i++) { const id = await combo.getAttribute("aria-activedescendant"); if (id) texts.push((await page.locator(`[id="${id}"]`).innerText()).split("\n")[0]); await page.keyboard.press("ArrowDown"); }
  k.comboSkipsDisabled = { sawCotton: texts.some((t) => t.startsWith("Cotton")), seq: texts };
  await page.keyboard.press("Escape");

  // multi-select: chips + Backspace
  const multi = s.getByRole("combobox", { name: "Multi-select" });
  const chipCount = () => s.getByRole("button", { name: /^Remove / }).count();
  const before = await chipCount();
  await multi.focus(); await page.keyboard.press("Backspace");
  const afterBs = await chipCount();
  await s.getByRole("button", { name: /^Remove / }).first().click();
  const afterClick = await chipCount();
  await multi.focus(); await page.keyboard.type("so"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  k.multi = { before, afterBackspace: afterBs, afterRemoveClick: afterClick, afterAdd: await chipCount(), stillOpen: await multi.getAttribute("aria-expanded") };
  await page.keyboard.press("Escape");

  // stepper
  const sp = s.getByRole("spinbutton", { name: "Quantity", exact: true });
  await sp.focus(); await page.keyboard.press("ArrowUp"); const up = await sp.getAttribute("aria-valuenow");
  await page.keyboard.press("PageUp"); const pu = await sp.getAttribute("aria-valuenow");
  await page.keyboard.press("End"); const end = await sp.getAttribute("aria-valuenow");
  await page.keyboard.press("ArrowUp"); const clamped = await sp.getAttribute("aria-valuenow");
  await page.keyboard.press("Home"); const home = await sp.getAttribute("aria-valuenow");
  await sp.fill("999"); await page.keyboard.press("Tab"); const typed = await sp.getAttribute("aria-valuenow");
  k.stepper = { arrowUp: up, pageUp: pu, end, clampedAtMax: clamped, home, typed999: typed };

  // currency: minor units shown in hint
  const price = s.getByRole("textbox", { name: "Price", exact: true });
  await price.focus(); await page.keyboard.press("Control+a"); await page.keyboard.type("4.35");
  const hint1 = await s.getByText(/^Stored as/).first().innerText();
  await page.keyboard.press("Control+a"); await page.keyboard.type("1.005");
  const err = await s.getByText("Enter a valid amount").count();
  await page.keyboard.press("Control+a"); await page.keyboard.type("1,234.5");
  const hint2 = await s.getByText(/^Stored as/).first().innerText();
  k.currency = { typed435: hint1, thirdDecimalError: err > 0, grouped: hint2 };
  await page.keyboard.press("Tab");
  k.currencyBlurFormat = await price.inputValue();

  // radio arrows
  const std = s.getByRole("radio", { name: /Standard/ });
  await std.focus(); await page.keyboard.press("ArrowUp");
  k.radio = { basicChecked: await s.getByRole("radio", { name: /^Basic/ }).isChecked() };

  // file drop: invalid type, too large, then a valid one with progress
  const fi = s.locator('input[type=file]');
  await fi.setInputFiles([{ name: "x.exe", mimeType: "application/x-msdownload", buffer: Buffer.from("abc") }, { name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(3 * 1024 * 1024) }]);
  k.fileRejected = await s.locator("ul[role=alert] li").allInnerTexts();
  await fi.setInputFiles([{ name: "ok.png", mimeType: "image/png", buffer: Buffer.alloc(2048, 1) }]);
  await page.waitForTimeout(500);
  k.fileProgressShown = await s.getByRole("progressbar").count();
  // drag and drop
  await page.evaluate(() => {
    const el = document.querySelector("[data-fk-drop]")!;
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(100)], "dropped.pdf", { type: "application/pdf" }));
    (window as any).__dt = dt;
    el.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(100);
  k.dragState = await page.evaluate(() => document.querySelector("[data-fk-drop]")!.hasAttribute("data-drag"));
  await s.locator("[data-fk-drop]").screenshot({ path: `${dir}/drag-active.png` });
  await page.evaluate(() => document.querySelector("[data-fk-drop]")!.dispatchEvent(new DragEvent("drop", { dataTransfer: (window as any).__dt, bubbles: true, cancelable: true })));
  await page.waitForTimeout(3500);
  k.fileDone = await s.getByText(/uploaded/).count();
  k.fileLimit = await s.locator("ul[role=alert] li").allInnerTexts();
  // keyboard: Tab to the file input and see the focus ring on the label
  await fi.focus();
  k.fileFocusRing = await s.locator("[data-fk-drop]").evaluate((el) => getComputedStyle(el).boxShadow !== "none");

  // submit: focus first invalid, then second pass moves to next
  const form = page.getByRole("form", { name: "Validation demo" });
  await form.getByRole("button", { name: "Submit" }).click();
  await page.waitForTimeout(300);
  const f1 = await page.evaluate(() => document.activeElement?.closest("label")?.textContent ?? document.activeElement?.id ?? document.activeElement?.tagName);
  k.submitFocus = { activeLabel: await page.evaluate(() => { const a = document.activeElement as HTMLInputElement; return a?.labels?.[0]?.textContent ?? a?.getAttribute("aria-label") ?? a?.tagName; }), f1, alerts: await form.locator("[role=alert]").count() };
  await form.getByRole("textbox", { name: /Batch name/ }).fill("B1");
  await form.getByRole("combobox").fill("Wheat"); await page.keyboard.press("Enter");
  await form.getByRole("button", { name: "Submit" }).click(); await page.waitForTimeout(300);
  k.submitFocus2 = await page.evaluate(() => { const a = document.activeElement as HTMLInputElement; return a?.labels?.[0]?.textContent ?? a?.getAttribute("aria-label") ?? a?.tagName; });
  await s.screenshot({ path: `${dir}/light-1440-after-interaction.png` });
  k.axeAfter = await axeNow(page, "main");
  out.keyboard = k;
  await ctx.close();

  // 3. Forced colors + reduced motion screenshot
  const fc = await open("light", 1024, { forcedColors: "active", reducedMotion: "reduce" });
  const fs_ = sec(fc.page); await fs_.scrollIntoViewIfNeeded();
  await fs_.getByRole("combobox", { name: "Combobox", exact: true }).focus(); await fc.page.keyboard.press("ArrowDown");
  await fc.page.waitForTimeout(300);
  await fc.page.screenshot({ path: `${dir}/forced-colors-1024.png` });
  out.forcedColors = { hscroll: await fc.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth) };
  await fc.ctx.close();
} finally { await browser.close(); console.log(JSON.stringify(out, null, 1)); }

void path;

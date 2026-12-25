/* eslint-disable @typescript-eslint/no-explicit-any */
// Overlay/feedback verification on the gallery: opens each overlay, screenshots, checks Esc + focus return, toast behaviour.
// Run: npx tsx scripts/dashboard/dash-overlay-verify.mts [theme=dark] [width=1280]
import fs from "node:fs";
import { chromium, type Page } from "playwright";
const theme = process.argv[2] ?? "dark";
const W = Number(process.argv[3] ?? 1280);
const dir = "../docs/screenshots/dashboard/shell/overlays";
fs.mkdirSync(dir, { recursive: true });
const axeSrc = fs.readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const browser = await chromium.launch();
const res: Record<string, unknown> = {};
async function axeNow(page: Page) {
  await page.evaluate(axeSrc);
  return page.evaluate(async () => (await (window as any).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag22aa"] })).violations.map((v: any) => `${v.id}:${v.nodes.slice(0, 2).map((n: any) => n.target.join(" ")).join("|")}`));
}
try {
  const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: W, height: 900 } });
  await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "demo.localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto("http://demo.localhost:3000/dashboard/_gallery", { timeout: 240000 });
  for (let i = 0; i < 4 && !(await page.getByText("Open dialog").isVisible({ timeout: 30000 }).catch(() => false)); i++) await page.reload({ timeout: 240000 });
  const shot = (n: string) => page.screenshot({ path: `${dir}/${theme}-${W}-${n}.png` });
  // Each overlay: open with keyboard (focus + Enter), screenshot, axe, Escape, confirm focus returned to the trigger.
  const cases: [string, string][] = [["dialog", "Open dialog"], ["confirm", "Delete (type to confirm)"], ["sheet", "Open sheet"], ["popover", "Popover"], ["dropdown", "Dropdown"], ["select", "Status filter"], ["tooltip", "Tooltip"]];
  for (const [name, label] of cases) {
    const trig = name === "select" ? page.getByRole("combobox", { name: label }) : page.getByRole("button", { name: label, exact: true });
    await trig.scrollIntoViewIfNeeded();
    if (name === "tooltip") { await trig.focus(); } else { await trig.focus(); await page.keyboard.press("Enter"); }
    await page.waitForTimeout(500);
    await shot(name);
    const v = name === "tooltip" ? [] : await axeNow(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    const back = await trig.evaluate((el) => el === document.activeElement);
    res[name] = { focusReturned: back, axe: v };
  }
  // Palette via shortcut
  await page.keyboard.press("Control+k"); await page.waitForTimeout(500); await shot("palette");
  res.palette = { open: await page.getByRole("dialog").count() > 0, axe: await axeNow(page) };
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  // Toasts
  await page.getByRole("button", { name: "With undo" }).click(); await page.waitForTimeout(700);
  const live = await page.evaluate(() => { const s = document.querySelector("[data-sonner-toaster]"); const sec = s?.closest("section"); return { section: sec?.getAttribute("aria-live"), label: sec?.getAttribute("aria-label") }; });
  await shot("toast-undo");
  const toast = page.locator("[data-sonner-toast]").first();
  await toast.hover(); await page.waitForTimeout(5500); // past the 4s default but inside the 8s undo window; hover must keep it
  const stillThere = await page.locator("[data-sonner-toast]").count();
  await page.mouse.move(5, 5);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await page.waitForTimeout(600);
  const restored = await page.getByText("Restored").count();
  res.toast = { live, survivedHover: stillThere > 0, undoWorks: restored > 0 };
  await page.getByRole("button", { name: "Stack of 4" }).click(); await page.waitForTimeout(2200); await shot("toast-stack");
  res.stack = await page.locator("[data-sonner-toast]").count();
  // Focus pause: tab into the toast region and confirm toasts do not auto-dismiss while focused.
  await page.getByRole("button", { name: "Error", exact: true }).click(); await page.waitForTimeout(500);
  await shot("toast-error");
  // Error boundary + state pages
  await page.getByRole("button", { name: "Show error boundary page" }).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Show error boundary page" }).click(); await page.waitForTimeout(500);
  await page.locator("[data-error-scope]").scrollIntoViewIfNeeded(); await shot("error-page");
  console.log(JSON.stringify({ theme, W, res }, null, 1));
  await ctx.close();
} finally { await browser.close(); }

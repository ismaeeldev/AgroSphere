// DEV-ONLY: read-only interaction + keyboard pass on the demo tenant (no mutations; dialogs are opened and cancelled).
import { chromium } from "playwright";
const base = "http://demo.localhost:3000";
const browser = await chromium.launch();
const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth.json", viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.setDefaultTimeout(30000);
const log = (...a: unknown[]) => console.log(...a);
const ready = async () => { await page.waitForTimeout(1200); await page.waitForFunction(() => !document.querySelector("[aria-busy=true], .animate-pulse"), null, { timeout: 90000 }).catch(() => {}); };
const t = async (n: string, f: () => Promise<unknown>) => { try { log("OK  ", n, (await f()) ?? ""); } catch (e) { log("FAIL", n, String(e).split("\n")[0].slice(0, 160)); } };
const activeLabel = () => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? (a.getAttribute("aria-label") ?? a.textContent ?? a.tagName).slice(0, 50) : "none"; });
for (const [slug, noun] of [["discounts", "code"], ["bundles", "bundle"], ["invoices", "invoice"], ["reviews", "review"], ["subscribers", "subscriber"]] as const) {
  log("==", slug);
  await page.goto(`${base}/dashboard/${slug}`, { waitUntil: "load", timeout: 240000 }); await ready();
  await t("row menu opens by keyboard, Esc returns focus to trigger", async () => {
    const trig = page.getByRole("button", { name: /^Actions for/ }).first();
    if (!(await trig.count())) return "no rows";
    const label = await trig.getAttribute("aria-label");
    await trig.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    const items = await page.getByRole("menuitem").allInnerTexts();
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Escape"); await page.waitForTimeout(400);
    return `${label} items=${JSON.stringify(items)} focusBack=${(await activeLabel()) === label}`;
  });
  await t("Views popover opens/closes", async () => {
    await page.getByRole("button", { name: /Views/ }).first().click(); await page.waitForTimeout(400);
    const n = await page.getByRole("button", { name: /Needs|Live|Refunded|Awaiting|Flagged|Confirmed|Empty/ }).count();
    await page.keyboard.press("Escape"); return `presets visible=${n}`;
  });
  await t("search -> chip -> clear", async () => {
    const box = page.getByRole("searchbox").first().or(page.getByRole("textbox", { name: /search/i }).first());
    await box.fill("zzzz-none"); await page.waitForTimeout(1800); await ready();
    const url = page.url(); const empty = await page.getByText(/No .* match|No subscribers|No .* yet/).count();
    const clear = page.getByRole("button", { name: /Clear filters|Clear search/ }).first();
    await clear.click(); await page.waitForTimeout(1500); await ready();
    return `qInUrl=${url.includes("q=zzzz")} emptyShown=${empty > 0} clearedUrl=${!page.url().includes("q=")}`;
  });
  await t("sort header + density toggle", async () => {
    await page.getByRole("button", { name: "Compact" }).click(); await page.waitForTimeout(300);
    const d = await page.locator("[data-density]").first().getAttribute("data-density").catch(() => "?");
    await page.getByRole("button", { name: "Default" }).click();
    const th = page.locator("th[aria-sort] button, th button").first();
    if (await th.count()) { await th.click(); await page.waitForTimeout(1500); }
    return `density=${d} url=${page.url().replace(base, "")}`;
  });
  await t("status chip filter toggles", async () => {
    await page.goto(`${base}/dashboard/${slug}`, { waitUntil: "load" }); await ready();
    const chip = page.getByRole("button", { name: /^Filter by (status|payment)/ }).first();
    if (!(await chip.count())) return "no chip";
    await chip.click(); await page.waitForTimeout(1500);
    const on = page.url().includes("status="); await page.getByRole("button", { name: /^Filter by (status|payment)/ }).first().click(); await page.waitForTimeout(1500);
    return `filtered=${on} cleared=${!page.url().includes("status=")}`;
  });
}
log("== discounts dialog");
await page.goto(`${base}/dashboard/discounts`, { waitUntil: "load" }); await ready();
await t("New discount dialog: Esc closes, focus returns", async () => {
  const btn = page.getByRole("button", { name: "New discount" });
  await btn.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  const open = await page.getByRole("dialog").count(); await page.keyboard.press("Escape"); await page.waitForTimeout(500);
  return `open=${open} closed=${(await page.getByRole("dialog").count()) === 0} focusReturned=${(await activeLabel()).includes("New discount")}`;
});
await t("discount validation (empty submit)", async () => {
  await page.getByRole("button", { name: "New discount" }).click();
  await page.getByRole("button", { name: "Create discount" }).click(); await page.waitForTimeout(500);
  const a = await page.getByRole("dialog").locator("[role=alert]").allInnerTexts(); await page.keyboard.press("Escape"); return JSON.stringify(a);
});
log("== mobile 390");
await page.setViewportSize({ width: 390, height: 800 });
for (const slug of ["discounts", "bundles", "reviews", "invoices", "subscribers", "categories"]) {
  await page.goto(`${base}/dashboard/${slug}`, { waitUntil: "load" }); await ready();
  const m = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > innerWidth + 1, small: [...document.querySelectorAll("button, a[href]")].filter((e) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 40 || r.width < 40) && getComputedStyle(e).visibility !== "hidden"; }).map((e) => (e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 25)).slice(0, 6) }));
  log(slug, JSON.stringify(m));
}
await browser.close();

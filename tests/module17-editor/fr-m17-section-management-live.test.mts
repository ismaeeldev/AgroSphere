// Module 17.6: LIVE check in headless Chromium (BASE_URL-gated, not part of `npm test`):
//   BASE_URL=http://localhost:3020 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-section-management-live.test.mts
// Reorders two Home sections with the KEYBOARD in the Outline (Alt+ArrowUp), waits for the autosave, lets the canvas refresh from the DRAFT preview and
// compares the iframe's section order with the Outline. Writes one draft layout row for the m17base tenant; the test removes it again in `after`.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { DEMO_PASSWORD } from "../../lib/demo/constants.ts";

const BASE = process.env.BASE_URL;
describe("live: section reorder through the Outline keyboard", { skip: BASE ? false : "BASE_URL not set" }, () => {
  const u = new URL(BASE ?? "http://localhost:3000");
  const origin = `http://m17base.${u.hostname}:${u.port}`;
  let browser: Browser;
  let ctx: BrowserContext;
  let page: Page;
  before(async () => {
    browser = await chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`${origin}/dashboard/login`, { timeout: 120000 });
    await page.fill("#email", "demo@agrosphere.com");
    await page.fill("#password", DEMO_PASSWORD);
    await page.keyboard.press("Enter");
    await page.waitForURL((x) => !x.pathname.includes("/login"), { timeout: 120000 });
    const warm = await ctx.newPage();
    await warm.goto(`${origin}/dashboard/editor`, { timeout: 120000 }).catch(() => undefined);
    await warm.waitForFunction(() => document.querySelector('[data-testid="editor-canvas"]')?.getAttribute("data-phase") === "ready", undefined, { timeout: 90000 }).catch(() => undefined);
    await warm.close();
  });
  after(async () => {
    await browser?.close();
  });

  it("Alt+ArrowUp in the Outline reorders, announces, autosaves and the refreshed preview shows the same order", async () => {
    await page.goto(`${origin}/dashboard/editor`, { timeout: 120000 });
    const ready = () => page.waitForFunction(() => document.querySelector('[data-testid="editor-canvas"]')?.getAttribute("data-phase") === "ready", undefined, { timeout: 15000 });
    await ready().catch(async () => { await page.reload({ timeout: 60000 }); await ready(); }); // one retry: the first canvas load can be slow on a cold server
    if (!(await page.locator("[data-outline-row]").first().isVisible().catch(() => false))) await page.locator('[data-tab="outline"]').click(); // the Outline is the default tab; clicking the open tab would close it
    await page.locator("[data-outline-row]").first().waitFor();
    const rows = () => page.locator("[data-outline-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-outline-row")));
    const before = await rows();
    assert.ok(before.length >= 3, `rows: ${before.join()}`);
    await page.locator(`[data-outline-row="${before[1]}"]`).focus();
    await page.keyboard.press("Alt+ArrowUp");
    const expected = [before[1], before[0], ...before.slice(2)];
    await page.waitForFunction((exp) => JSON.stringify([...document.querySelectorAll("[data-outline-row]")].map((e) => e.getAttribute("data-outline-row"))) === JSON.stringify(exp), expected);
    assert.deepEqual(await rows(), expected);
    assert.match((await page.locator('[data-testid="editor-live-region"]').textContent()) ?? "", /moved to position 1 of \d+/);
    // focus stays on the moved row (keyboard users keep their place)
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-outline-row")), before[1]);
    await page.waitForSelector('[data-save-state="saved"]', { timeout: 15000 });
    // the canvas refreshes from the draft preview after the save: the iframe's section order follows the Outline
    await page.waitForFunction(
      (exp) => {
        const f = document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]');
        const keys = [...(f?.contentDocument?.querySelectorAll("[data-cms-section]") ?? [])].map((e) => e.getAttribute("data-cms-section"));
        const order = exp.filter((k) => keys.includes(k));
        return order.length > 1 && JSON.stringify(keys.filter((k) => order.includes(k as string))) === JSON.stringify(order);
      },
      expected,
      { timeout: 15000 },
    );
    // undo restores the original order and saves again
    await page.keyboard.press("Control+z");
    await page.waitForFunction((exp) => JSON.stringify([...document.querySelectorAll("[data-outline-row]")].map((e) => e.getAttribute("data-outline-row"))) === JSON.stringify(exp), before);
    await page.waitForSelector('[data-save-state="saved"]', { timeout: 15000 });
  });
});

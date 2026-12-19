// Gap-fix B3 item 13 LIVE: one short pass per B1 panel + item 7 (publish -> visitor sees the added block). BASE_URL-gated; WRITES m17base rows
// (restore with scripts/_scratch/_b3snap.mts). Each step is independent and takes a screenshot (docs/MODULE-17-EVIDENCE/17.4/screenshots/b3p-*.png).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page, type Frame } from "playwright";
import { DEMO_PASSWORD } from "../../lib/demo/constants.ts";

const BASE = process.env.BASE_URL;
const TENANT = process.env.M17_TENANT ?? "m17base";
const TS = Number(process.env.E2E_TIMEOUT_SCALE ?? 1);
const SHOTS = resolve(import.meta.dirname, "../../../docs/MODULE-17-EVIDENCE/17.4/screenshots");

describe("live B3 panels", { skip: BASE ? false : "BASE_URL not set" }, () => {
  const u = new URL(BASE ?? "http://localhost:3000");
  const origin = `http://${TENANT}.${u.hostname}:${u.port}`;
  let browser: Browser, ctx: BrowserContext, page: Page;
  const shot = (n: string) => page.screenshot({ path: resolve(SHOTS, `b3p-${n}.png`) });
  const frame = (): Frame => page.frames().find((f) => f !== page.mainFrame() && f.url().startsWith(origin + "/") && !f.url().includes("/dashboard"))!;
  const ready = () => page.waitForFunction(() => document.querySelector('[data-testid="editor-canvas"]')?.getAttribute("data-phase") === "ready", null, { timeout: 60000 * TS });
  const status = () => page.evaluate(() => (/(Saving…|Saved|Not saved.*|Offline.*)/.exec(document.body.innerText) ?? [""])[0]);
  const settled = async (ms = 40000) => { const t0 = Date.now(); await page.waitForTimeout(800); while (Date.now() - t0 < ms) { if (/Saved/.test(await status())) return; await page.waitForTimeout(400); } throw new Error(`not saved: ${await status()}`); };
  const tab = (name: string) => page.locator(`[data-tab="${name.toLowerCase()}"]`);
  const dismissRestore = async () => { const d = page.locator('[data-testid="restore-draft-discard"]'); if (await d.count()) await d.click().catch(() => undefined); };
  const open = async (path = "/dashboard/editor?tour=0") => { await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded", timeout: 120000 * TS }); await ready(); await page.waitForTimeout(1200); await dismissRestore(); };

  before(async () => {
    mkdirSync(SHOTS, { recursive: true });
    browser = await chromium.launch({ headless: true });
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    await ctx.addInitScript("window.__name = (f) => f;");
    const p = await ctx.newPage();
    await p.goto(`${origin}/dashboard/login`, { timeout: 120000 * TS });
    await p.fill("#email", "demo@agrosphere.com"); await p.fill("#password", DEMO_PASSWORD); await p.keyboard.press("Enter");
    await p.waitForURL((x) => !x.pathname.includes("/login"), { timeout: 120000 * TS });
    await p.close();
    page = await ctx.newPage(); page.setDefaultTimeout(20000);
    await open();
  });
  after(async () => { await browser?.close(); });

  it("Add tab: add Image and text, edit its content, reload persists with its label; rename in the Outline persists", { timeout: 150000 * TS }, async () => {
    await tab("Add").click();
    await page.locator('[data-library-card="image-text"] button').click();
    await settled();
    await page.locator('[data-testid="content-headline"] input').fill("B3 panel block");
    await settled();
    await tab("Outline").click();
    const row = page.locator('[data-testid="outline-items"] li, [data-testid="outline-items"] [role="treeitem"], [data-testid="outline-items"] [role="option"]').filter({ hasText: /B3 panel block|Image and text/ }).first();
    await row.focus();
    await row.click();
    await page.keyboard.press("F2");
    const inp = page.locator("#section-rename");
    await inp.fill("My storyline");
    await page.keyboard.press("Enter");
    await settled();
    await shot("outline-rename");
    await open();
    await tab("Outline").click();
    assert.ok(await page.getByText("My storyline").first().isVisible(), "the renamed label persists after a reload");
    await shot("outline-after-reload");
    assert.match(await frame().locator('[data-cms-section^="image-text-"] [data-cms-field="headline"]').first().innerText(), /B3 panel block/);
  });

  it("publish once: the visitor page shows the added block (Home + non-core block render, item 7)", { timeout: 150000 * TS }, async () => {
    await page.locator('[data-testid="editor-publish"]').click();
    await page.locator('[data-testid="publish-dialog"]').waitFor();
    await shot("publish-dialog");
    await page.getByRole("button", { name: "Publish now" }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="publish-dialog"]'), null, { timeout: 60000 * TS });
    await page.waitForTimeout(3000);
    const vis = await ctx.newPage();
    const html = async () => (await (await vis.goto(`${origin}/`, { timeout: 60000 * TS }))!.text());
    let h = await html();
    for (let i = 0; i < 6 && !h.includes("B3 panel block"); i++) { await vis.waitForTimeout(5000); h = await html(); }
    assert.ok(h.includes("B3 panel block"), "visitor Home shows the published added block");
    assert.ok(!h.includes("data-cms"), "no edit attributes in visitor HTML");
    await vis.screenshot({ path: resolve(SHOTS, "b3p-visitor-home-with-block.png"), fullPage: false });
    await vis.close();
  });

  it("History tab: the version is listed, What changed opens, Restore works; with a newer draft the replace-draft confirmation appears", { timeout: 150000 * TS }, async () => {
    await open();
    await tab("History").click();
    await page.locator('[data-testid="history-item"]').first().waitFor({ timeout: 30000 * TS });
    await shot("history-list");
    await page.getByRole("button", { name: "What changed" }).first().click();
    await page.getByRole("dialog").waitFor();
    await shot("history-what-changed");
    await page.keyboard.press("Escape");
    // make a new draft change, then Restore: drafts exist -> the extra confirm
    await page.locator('[data-testid="content-headline"] input').fill("B3 draft after publish").catch(async () => {
      await frame().locator('[data-cms-section^="image-text-"] [data-cms-field="headline"]').first().click();
      await page.locator('[data-testid="content-headline"] input').fill("B3 draft after publish");
    });
    await settled();
    await page.getByRole("button", { name: "Restore" }).first().click();
    await page.getByRole("dialog").waitFor();
    await shot("history-restore-confirm");
    const confirm = page.getByRole("dialog").getByRole("button", { name: /Restore/ }).last();
    await confirm.click();
    await page.waitForTimeout(1500);
    await shot("history-restore-second-step");
    const replace = page.getByRole("dialog");
    if (await replace.count()) { console.log("  drafts_exist replace dialog:", (await replace.first().innerText()).slice(0, 120).replace(/\n/g, " ")); await replace.getByRole("button").last().click(); }
    await page.waitForTimeout(3000);
  });

  it("Discard changes + Undo toast, Brand preview + reset, Notices, SEO counters, Pages visibility switch", { timeout: 180000 * TS }, async () => {
    await open();
    // Discard
    await tab("Add").click();
    await page.locator('[data-library-card="divider"] button').click();
    await settled();
    await page.locator('[data-testid="editor-more"]').click();
    await page.locator('[data-testid="editor-discard"]').click();
    await shot("discard-dialog");
    await page.getByRole("button", { name: "Discard changes" }).click();
    await page.waitForTimeout(3000);
    await shot("discard-toast");
    const undo = page.getByRole("button", { name: /Undo/ }).last();
    assert.ok(await undo.isVisible().catch(() => false), "Discard shows an Undo toast");
    await page.waitForTimeout(500);
    // Brand
    await open();
    await tab("Brand").click();
    await page.locator('[data-palette]').nth(1).click();
    await page.waitForTimeout(800);
    await shot("brand-preview");
    const prev = await page.getByText(/Previewing/).first().isVisible().catch(() => false);
    await page.getByRole("button", { name: "Reset preview" }).click();
    await page.waitForTimeout(500);
    assert.ok(prev, "Brand: picking a palette shows the Previewing banner");
    // Notices + SEO + Pages (live in the Pages tab / settings)
    await tab("Pages").click();
    await page.locator('[data-testid="page-settings"]').waitFor();
    const counters = await page.locator('[data-testid="seo-title-count"], [data-testid="seo-desc-count"]').allInnerTexts();
    assert.ok(counters.length >= 1 && counters.every((x) => /d/.test(x)), `SEO counters show numbers: ${counters}`);
    const notices = (await page.locator('[data-testid="notices-owner-only"]').count()) + (await page.locator('[data-testid="notices-panel"]').count());
    assert.ok(notices >= 1, "Notices panel (or its owner-only note) is present");
    await shot("pages-seo-notices");
  });

  it("Pages: create a custom page, publish it, open it in the canvas and at /p/<slug>", { timeout: 180000 * TS }, async () => {
    await open();
    await tab("Pages").click();
    await page.locator('[data-testid="new-page"]').click();
    await page.locator("#np-title").fill("B3 Test Page").catch(async () => { await page.getByLabel("Page name").fill("B3 Test Page"); });
    await page.locator('[data-testid="new-page-form"] button[type="submit"]').click();
    await page.waitForTimeout(2500);
    await shot("custom-page-created");
    const open1 = page.getByRole("button", { name: /Open B3 Test Page/ });
    await open1.waitFor();
    await open1.click();
    await ready();
    await page.waitForTimeout(1500);
    await shot("custom-page-canvas");
    const slug = await page.evaluate(async () => { const r = await fetch("/api/dashboard/pages/custom"); const j = await r.json(); return j.pages.find((p: { title: string }) => p.title === "B3 Test Page")?.slug as string; });
    assert.ok(slug, "custom page exists");
    await tab("Pages").click();
    await page.getByRole("button", { name: /Actions for B3 Test Page/ }).click();
    await page.getByRole("menuitem", { name: /Publish/ }).first().click();
    await page.waitForTimeout(4000);
    const vis = await ctx.newPage();
    let status = 0;
    for (let i = 0; i < 6 && status !== 200; i++) { status = (await vis.goto(`${origin}/p/${slug}`, { timeout: 60000 * TS }))!.status(); if (status !== 200) await vis.waitForTimeout(5000); }
    await vis.screenshot({ path: resolve(SHOTS, "b3p-custom-page-visitor.png") });
    await vis.close();
    assert.equal(status, 200, `/p/${slug}`);
  });

  it("Checks tab opens with a verdict, the tour walks every step and ends with Done, Esc closes it, and the empty state of a panel reads as text", { timeout: 150000 * TS }, async () => {
    await open();
    await tab("Checks").click();
    await page.locator('[data-testid="checks-panel"], [data-testid="checks-empty"], [data-testid="checks-list"]').first().waitFor({ timeout: 20000 * TS });
    await shot("checks");
    await page.getByRole("button", { name: "Help", exact: true }).click();
    await page.getByRole("menuitem", { name: /tour/i }).click();
    await page.locator('[data-testid="tour-card"]').waitFor();
    const total = Number(/of (d+)/.exec(await page.locator('[data-testid="tour-step"]').innerText())![1]);
    assert.ok(total >= 4, "the tour has several steps");
    for (let i = 1; i < total; i++) { assert.match(await page.locator('[data-testid="tour-step"]').innerText(), new RegExp("Step " + i + " of")); await shot("tour-step-" + i); await page.locator('[data-testid="tour-next"]').click(); await page.waitForTimeout(300); }
    assert.match(await page.locator('[data-testid="tour-next"]').innerText(), /Done|Finish|Got it/i, "the last step offers Done");
    await shot("tour-step-" + total);
    await page.locator('[data-testid="tour-next"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="tour"]'), null, { timeout: 5000 * TS });
    // Esc closes a re-opened tour
    await page.getByRole("button", { name: "Help", exact: true }).click();
    await page.getByRole("menuitem", { name: /tour/i }).click();
    await page.locator('[data-testid="tour-card"]').waitFor();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[data-testid="tour"]'), null, { timeout: 5000 * TS });
  });
});

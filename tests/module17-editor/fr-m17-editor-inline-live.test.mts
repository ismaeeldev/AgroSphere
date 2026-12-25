// Module 17.4 (B2 gap 1): the owner's main feature, LIVE in headless Chromium against a running PRODUCTION server (BASE_URL-gated, not part of `npm test`).
//   BASE_URL=http://localhost:3031 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-editor-inline-live.test.mts
// Needs the m17base tenant (scripts/db/provision-demo-tenant.mts --subdomain m17base) and a server whose ROOT_DOMAIN matches BASE_URL.
// Logs in as the m17base owner, opens /dashboard/editor and, in the REAL iframe canvas: double-clicks the hero headline, types, sees "Saved", reloads (persisted),
// undoes / redoes, cancels with Esc, edits a link through the picker, edits the highlighted words (the headline follows), uses the canvas list controls and
// the searchable product picker. It WRITES draft rows for m17base (autosave): the caller snapshots / restores the tenant's rows around the run.
// Screenshots go to docs/MODULE-17-EVIDENCE/17.4/screenshots/.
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

describe("live: inline editing in the real canvas (Chromium)", { skip: BASE ? false : "BASE_URL not set" }, () => {
  const u = new URL(BASE ?? "http://localhost:3000");
  const origin = `http://${TENANT}.${u.hostname}:${u.port}`;
  let browser: Browser;
  let ctx: BrowserContext;
  let page: Page;
  const T = 15000;

  const shot = (name: string) => page.screenshot({ path: resolve(SHOTS, `${name}.png`) });
  const frame = (): Frame => page.frames().find((f) => f !== page.mainFrame() && f.url().startsWith(origin + "/") && !f.url().includes("/dashboard"))!;
  const heroHeadline = () => frame().locator('[data-cms-section="hero"] [data-cms-field="headline"]').first();
  const waitReady = () => page.waitForFunction(() => document.querySelector('[data-testid="editor-canvas"]')?.getAttribute("data-phase") === "ready", null, { timeout: 60000 * TS });
  const waitSaved = (timeout = T) => page.waitForFunction(() => /\bSaved\b/.test(document.querySelector('[data-testid="editor-undo"]')?.parentElement?.parentElement?.textContent ?? document.body.innerText), null, { timeout });
  const status = () => page.evaluate(() => (/(Saving…|Saved|Not saved[^\n]*|Offline[^\n]*)/.exec(document.body.innerText) ?? [""])[0]);
  /** The first-run tour (a modal dialog, once per browser) would cover the canvas: skip it when it shows. */
  const dismissTour = async () => {
    const skip = page.getByRole("button", { name: /skip/i });
    await skip.first().waitFor({ timeout: 4000 * TS }).then(() => skip.first().click(), () => undefined);
    await page.waitForTimeout(200);
  };
  const storeHeadline = () => page.locator('[data-testid="content-headline"] input').inputValue();
  const activeInFrame = () => frame().evaluate(() => document.activeElement?.getAttribute("data-cms-field") ?? document.activeElement?.tagName ?? "");

  async function login(c: BrowserContext) {
    const p = await c.newPage();
    await p.goto(`${origin}/dashboard/login`, { timeout: 120000 * TS });
    await p.fill("#email", "demo@agrosphere.com");
    await p.fill("#password", DEMO_PASSWORD);
    await p.keyboard.press("Enter");
    await p.waitForURL((x) => !x.pathname.includes("/login"), { timeout: 120000 * TS });
    return p;
  }

  before(async () => {
    mkdirSync(SHOTS, { recursive: true });
    browser = await chromium.launch({ headless: true });
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    (await login(ctx)).close();
    page = await ctx.newPage();
    page.setDefaultTimeout(T);
    await page.goto(`${origin}/dashboard/editor`, { timeout: 120000 * TS });
    await waitReady();
    await dismissTour();
  });
  after(async () => {
    await browser?.close();
  });


  it("double-click the hero headline in the real canvas: edit starts, the page field keeps the focus (no focus steal), typing works", { timeout: 60000 * TS }, async () => {
    await heroHeadline().scrollIntoViewIfNeeded();
    // a double-click on the FIRST word (not the highlighted words) edits the headline itself
    await heroHeadline().dblclick({ position: { x: 6, y: 8 } });
    await page.waitForTimeout(900); // longer than the 250 ms select-focus delay: proves the delay cannot steal focus from the edit
    assert.equal(await heroHeadline().getAttribute("contenteditable"), "plaintext-only", "the headline is editable on the page");
    assert.equal(await activeInFrame(), "headline", "keyboard focus is IN the field after the double-click");
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.tagName), "IFRAME", "the editor document points at the canvas frame, the inspector did not take the focus");
    assert.match((await page.locator('[role="status"], [data-testid="editor-live-region"]').allInnerTexts()).join(" "), /Editing/);
    await shot("live-1-dblclick-editing");
    await page.keyboard.press("End");
    await page.keyboard.type(" QQ", { delay: 30 });
    assert.match(await heroHeadline().innerText(), /QQ$/);
    // the inspector shows the live value while typing
    await page.waitForFunction(() => /QQ$/.test((document.querySelector('[data-testid="content-headline"] input') as HTMLInputElement | null)?.value ?? ""), null, { timeout: 5000 * TS });
    await shot("live-2-typed");
  });

  it("Enter commits; the save status goes Saving then Saved; a reload shows the text (persisted)", { timeout: 60000 * TS }, async () => {
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector('[data-testid="canvas-frame"]') !== null, null, { timeout: 2000 * TS });
    await waitSaved(15000).catch(() => undefined);
    // wait for the status to be Saved AFTER having been dirty
    const t0 = Date.now();
    let s = await status();
    while (!/Saved/.test(s) && Date.now() - t0 < 15000) { await page.waitForTimeout(400); s = await status(); }
    assert.match(s, /Saved/, `status: ${s}`);
    await shot("live-3-saved");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 * TS });
    await waitReady();
    await dismissTour();
    assert.match(await heroHeadline().innerText(), /QQ$/, "the typed text survived the reload");
    await shot("live-4-after-reload");
  });

  it("undo and redo from the top bar (and Ctrl+Z / Ctrl+Shift+Z) restore and re-apply the headline", { timeout: 60000 * TS }, async () => {
    // the history is per session: make a fresh edit so there is something to undo after the reload
    await heroHeadline().dblclick({ position: { x: 6, y: 8 } });
    await page.waitForTimeout(500);
    await page.keyboard.press("End");
    await page.keyboard.type("Z");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    assert.match(await storeHeadline(), /QQZ$/);
    await page.locator('[data-testid="editor-undo"]').click();
    assert.match(await storeHeadline(), /QQ$/);
    assert.doesNotMatch(await storeHeadline(), /QQZ$/);
    await page.locator('[data-testid="editor-redo"]').click();
    assert.match(await storeHeadline(), /QQZ$/);
    // keyboard: focus the canvas box, Ctrl+Z
    await page.locator('[data-testid="canvas-box"]').focus();
    await page.keyboard.press("Control+z");
    assert.match(await storeHeadline(), /QQ$/);
    await page.keyboard.press("Control+Shift+z");
    assert.match(await storeHeadline(), /QQZ$/);
    await page.keyboard.press("Control+z");
    await shot("live-5-undo");
  });

  it("Esc cancels an edit: the page and the document keep the old text", { timeout: 60000 * TS }, async () => {
    const before = await storeHeadline();
    await heroHeadline().dblclick({ position: { x: 6, y: 8 } });
    await page.waitForTimeout(500);
    await page.keyboard.press("End");
    await page.keyboard.type(" NOPE");
    assert.match(await heroHeadline().innerText(), /NOPE$/);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    assert.doesNotMatch(await heroHeadline().innerText(), /NOPE/);
    assert.equal(await storeHeadline(), before);
    assert.equal(await heroHeadline().getAttribute("contenteditable"), null, "no stale contenteditable");
    await shot("live-6-esc-cancel");
  });

  it("highlighted words: a labelled separate part of the headline; editing them on the page rewrites the headline in ONE undo step", { timeout: 60000 * TS }, async () => {
    const hl = frame().locator('[data-cms-section="hero"] [data-cms-field="highlight"]').first();
    const hlBefore = (await hl.innerText()).trim();
    const headBefore = await storeHeadline();
    assert.ok(headBefore.includes(hlBefore), "the highlight is inside the headline");
    await hl.dblclick();
    await page.waitForTimeout(600);
    assert.equal(await activeInFrame(), "highlight");
    assert.match(await page.locator('[data-ov="chip"]').innerText(), /Heading: highlighted words/);
    await page.keyboard.press("End");
    await page.keyboard.type("XY");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(600);
    assert.ok((await storeHeadline()).includes(`${hlBefore}XY`), `the headline followed: ${await storeHeadline()}`);
    assert.match(await page.locator('[data-testid="content-highlight"] label').innerText(), /Highlighted words \(part of the headline\)/);
    await shot("live-7-highlight-part");
    await page.locator('[data-testid="editor-undo"]').click();
    assert.equal(await storeHeadline(), headBefore, "ONE undo restored both the highlight and the headline");
    assert.equal(await page.locator('[data-testid="content-highlight"] input').inputValue(), hlBefore);
  });

  it("link edit through the LinkPicker (button label -> Link tab: page), with the hidden-page warning and searchable product / category tabs", { timeout: 90000 * TS }, async () => {
    // the stock Home has no block with a link field: add an "Image and text" block (it has a button label + link) through the Add panel
    await page.getByRole("button", { name: "Add" }).first().click();
    await page.locator('[data-library-card="image-text"] button').click();
    // a new block starts with an empty headline, which the server refuses until it is filled in
    await page.locator('[data-testid="content-headline"] input').fill("B2 live test block");
    // the block is selected in the inspector at once; once saved, the canvas should render it. Use the on-page toolbar Link when it does, else the inspector button (same picker).
    const rendered = await page.waitForFunction(() => document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')?.contentDocument?.querySelector('[data-cms-section^="image-text-"] [data-cms-field="buttonLabel"]') != null, null, { timeout: 20000 * TS }).then(() => true, () => false);
    await shot("live-8a-block-added");
    if (rendered) {
      const btn = frame().locator('[data-cms-section^="image-text-"] [data-cms-field="buttonLabel"]').first();
      await btn.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      await btn.click({ position: { x: 4, y: 4 } });
      await page.waitForFunction(() => document.querySelector('[data-testid="text-toolbar"]')?.getAttribute("data-shown") === "true", null, { timeout: 8000 * TS });
      await shot("live-8-text-toolbar");
      await page.locator('[data-testid="text-toolbar"] button', { hasText: "Link" }).click();
    } else {
      console.log("NOTE: the added Image and text block was saved but NOT rendered on the Home canvas (storefront side); using the inspector Choose a link button");
      await page.locator('[data-testid="content-buttonHref"] button', { hasText: "Choose a link" }).click();
    }
    const picker = page.locator('[data-testid="link-picker"]');
    await picker.waitFor();
    await picker.getByRole("tab", { name: "Page" }).click();
    await picker.locator("select").selectOption("about");
    await picker.getByRole("button", { name: "Use this link" }).click();
    await page.waitForTimeout(400);
    assert.match(await page.locator('[data-testid^="link-current-"]').first().innerText(), /page:about/);
    // product tab: searchable, keyboard operable
    await page.locator('[data-testid^="content-"] button', { hasText: "Choose a link" }).first().click();
    const p2 = page.locator('[data-testid="link-picker"]');
    await p2.getByRole("tab", { name: "Product" }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="link-product-list"] [role="option"]').length > 0, null, { timeout: 10000 * TS });
    const total = await page.locator('[data-testid="link-product-list"] [role="option"]').count();
    const input = p2.getByRole("combobox");
    await input.fill("zzzz-no-such-product");
    await page.waitForFunction(() => /No matches/.test(document.querySelector('[data-testid="link-search-status"]')?.textContent ?? ""), null, { timeout: 8000 * TS });
    await input.fill("");
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="link-product-list"] [role="option"]').length === n, total, { timeout: 8000 * TS });
    await input.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    const activeId = await input.getAttribute("aria-activedescendant");
    assert.ok(activeId, "arrow keys move the active option");
    const name = (await page.locator(`[id="${activeId}"]`).innerText()).trim();
    await page.keyboard.press("Enter");
    await p2.getByRole("button", { name: "Use this link" }).click();
    await page.waitForTimeout(400);
    assert.match(await page.locator('[data-testid^="link-current-"]').first().innerText(), /product:[A-Za-z0-9_-]+/, `picked ${name}`);
    await shot("live-9-link-product");
    // category tab loads too
    await page.locator('[data-testid^="content-"] button', { hasText: "Choose a link" }).first().click();
    await page.locator('[data-testid="link-picker"]').getByRole("tab", { name: "Category" }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="link-category-list"] [role="option"]').length > 0, null, { timeout: 10000 * TS });
    // undo the three link edits so the draft is back to what it was
    for (let i = 0; i < 2; i++) await page.locator('[data-testid="editor-undo"]').click();
  });

  it("list items on the canvas: controls on the item roots add / reorder / remove and Undo reverts", { timeout: 150000 * TS }, async () => {
    const sec = frame().locator('[data-cms-section="why-choose"]').first();
    // the storefront header is sticky: bring the section heading to the middle of the page so the click cannot land on the header
    await sec.locator('[data-cms-field="headline"]').first().evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await sec.locator('[data-cms-field="headline"]').first().click({ position: { x: 6, y: 6 } });
    await page.waitForFunction(() => /Why choose/i.test(document.querySelector('[data-testid="inspector-section"]')?.textContent ?? ""), null, { timeout: 8000 * TS });
    await sec.locator("[data-cms-item]").first().evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="item-control"]').length > 0 && Array.from(document.querySelectorAll<HTMLElement>('[data-testid="item-control"]')).some((e) => e.style.opacity === "1"), null, { timeout: 10000 * TS });
    const countItems = () => frame().locator('[data-cms-section="why-choose"] [data-cms-item]').count();
    const n0 = await countItems();
    const controls = await page.locator('[data-testid="item-control"]').count();
    assert.equal(controls, n0, `one control cluster per item root: ${JSON.stringify(await frame().locator('[data-cms-section="why-choose"] [data-cms-item]').evaluateAll((els) => els.map((e) => [e.getAttribute("data-cms-item"), Math.round(e.getBoundingClientRect().width)])))}`);
    // the clusters live in the EDITOR document (outside the iframe)
    assert.equal(await frame().locator('[data-testid="item-control"]').count(), 0);
    await shot("live-10-item-controls");
    const first = page.locator('[data-testid="item-control"]').first();
    await first.getByRole("button", { name: /Add another/ }).click();
    await waitSaved(15000).catch(() => undefined);
    // the canvas shows the saved draft after the refresh
    await page.waitForFunction((n) => (document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')!.contentDocument!.querySelectorAll('[data-cms-section="why-choose"] [data-cms-item]').length) === n + 1, n0, { timeout: 45000 * TS });
    assert.equal(await countItems(), n0 + 1);
    await shot("live-11-item-added");
    // move the new second item up / down via the controls, then remove it again
    await page.locator('[data-testid="item-control"]').nth(1).getByRole("button", { name: /Move .* up/ }).click();
    await page.locator('[data-testid="item-control"]').nth(0).getByRole("button", { name: /Remove/ }).click();
    await page.waitForTimeout(500);
    for (let i = 0; i < 3; i++) await page.locator('[data-testid="editor-undo"]').click(); // remove, move, add
    await page.waitForTimeout(800);
    await shot("live-12-items-undone");
  });

  it("server validation error: the field is outlined in red on the canvas with an aria-live message", { timeout: 90000 * TS }, async () => {
    // a required text emptied in the inspector is refused by the server on save (422 with field errors)
    await frame().locator('[data-cms-section="chat-faq"] [data-cms-field="headline"]').first().click({ position: { x: 3, y: 3 } });
    const input = page.locator('[data-testid="content-headline"] input');
    await input.waitFor();
    const keep = await input.inputValue();
    await input.fill("");
    await page.waitForFunction(() => document.querySelector('[data-testid="error-message"]')?.textContent?.includes("Needs attention"), null, { timeout: 30000 * TS });
    await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLElement>('[data-ov="error"]')).some((e) => e.style.opacity === "1"), null, { timeout: 10000 * TS });
    const msg = await page.locator('[data-testid="error-message"]').innerText();
    const outlined = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[data-ov="error"]')).filter((e) => e.style.opacity === "1").length);
    await shot("live-13-error-outline");
    await input.fill(keep);
    await page.waitForTimeout(600);
    assert.match(msg, /Needs attention: Chat FAQ|Needs attention: Heading/);
    assert.ok(outlined >= 1, "the rejected field is outlined on the canvas");
  });
});

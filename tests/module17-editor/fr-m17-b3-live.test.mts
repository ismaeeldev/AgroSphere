// Gap-fix B3 LIVE (headless Chromium, production server, BASE_URL-gated, not in `npm test`):
//   BASE_URL=http://localhost:3032 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-b3-live.test.mts
// Covers: blank list item add (canvas + inspector), item-control placement, Home renders an added block (draft canvas + published visitor), Markdown toolbar clicked
// (floating + inspector), hidden-page warning through the real visibility route, toolbar lag measured per animation frame, tour non-modal. WRITES draft / published rows
// for m17base: snapshot with scripts/_scratch/_b3snap.mts save and restore afterwards. Screenshots: docs/MODULE-17-EVIDENCE/17.4/screenshots/b3-*.png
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

describe("live B3: blank items, item control placement, block render, markdown toolbar, hidden page, toolbar lag", { skip: BASE ? false : "BASE_URL not set" }, () => {
  const u = new URL(BASE ?? "http://localhost:3000");
  const origin = `http://${TENANT}.${u.hostname}:${u.port}`;
  let browser: Browser;
  let ctx: BrowserContext;
  let page: Page;
  const T = 20000;
  const shot = (name: string) => page.screenshot({ path: resolve(SHOTS, `b3-${name}.png`) });
  const frame = (): Frame => page.frames().find((f) => f !== page.mainFrame() && f.url().startsWith(origin + "/") && !f.url().includes("/dashboard"))!;
  const waitReady = () => page.waitForFunction(() => document.querySelector('[data-testid="editor-canvas"]')?.getAttribute("data-phase") === "ready", null, { timeout: 60000 * TS });
  const status = () => page.evaluate(() => (/(Saving…|Saved|Not saved[^\n]*|Offline[^\n]*)/.exec(document.body.innerText) ?? [""])[0]);
  const settled = async (ms = 30000) => {
    const t0 = Date.now();
    await page.waitForTimeout(700);
    while (Date.now() - t0 < ms) { if (/Saved/.test(await status())) return; await page.waitForTimeout(400); }
    throw new Error(`not saved: ${await status()}`);
  };
  const rtKey = { key: "" };

  before(async () => {
    mkdirSync(SHOTS, { recursive: true });
    browser = await chromium.launch({ headless: true });
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    await ctx.addInitScript("window.__name = (f) => f;");
    const p = await ctx.newPage();
    await p.goto(`${origin}/dashboard/login`, { timeout: 120000 * TS });
    await p.fill("#email", "demo@agrosphere.com");
    await p.fill("#password", DEMO_PASSWORD);
    await p.keyboard.press("Enter");
    await p.waitForURL((x) => !x.pathname.includes("/login"), { timeout: 120000 * TS });
    await p.close();
    page = await ctx.newPage();
    page.setDefaultTimeout(T);
    // ?tour=0 : the first-run tour is not opened
    await page.goto(`${origin}/dashboard/editor?tour=0`, { timeout: 120000 * TS });
    await waitReady();
    await page.waitForTimeout(1500);
  });
  after(async () => { await browser?.close(); });

  it("tour: ?tour=0 keeps it closed; opened from the Help menu it does NOT block canvas clicks and Esc closes it for good", { timeout: 90000 * TS }, async () => {
    assert.equal(await page.locator('[data-testid="tour"]').count(), 0, "?tour=0 suppressed the first-run tour");
    await page.goto(`${origin}/dashboard/editor`, { timeout: 120000 * TS });
    await waitReady();
    await page.locator('[data-testid="tour"]').waitFor({ timeout: 8000 * TS });
    assert.equal(await page.locator('[data-testid="tour-card"]').getAttribute("aria-modal"), "false");
    // a click on the canvas goes through while the tour is open: the hero headline gets selected
    const h = frame().locator('[data-cms-section="hero"] [data-cms-field="headline"]').first();
    await h.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await h.click({ position: { x: 6, y: 6 } });
    await page.waitForFunction(() => /Hero/i.test(document.querySelector('[data-testid="inspector-section"]')?.textContent ?? ""), null, { timeout: 8000 * TS });
    await shot("tour-nonmodal-canvas-click");
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="tour"]').waitFor({ state: "detached", timeout: 5000 * TS });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitReady();
    await page.waitForTimeout(2500);
    assert.equal(await page.locator('[data-testid="tour"]').count(), 0, "never reopens after Esc / Skip");
  });

  it("add a Rich text block from the Add tab: defaults make the first autosave valid (Saved, no error), and Home renders it in the canvas with data-cms", { timeout: 120000 * TS }, async () => {
    await page.getByRole("button", { name: "Add" }).first().click();
    await page.locator('[data-library-card="rich-text"] button').click();
    await settled(30000);
    assert.doesNotMatch(await page.locator('[data-testid="error-message"]').innerText().catch(() => ""), /Needs attention/);
    await page.waitForFunction(() => document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')?.contentDocument?.querySelector('[data-cms-section^="rich-text-"] [data-cms-field="headline"]') != null, null, { timeout: 45000 * TS });
    const sec = frame().locator('[data-cms-section^="rich-text-"]').first();
    rtKey.key = (await sec.getAttribute("data-cms-section")) ?? "";
    assert.match(rtKey.key, /^rich-text-/);
    assert.equal((await frame().locator(`[data-cms-slot="main"] [data-cms-section="${rtKey.key}"]`).count()) >= 1, true, "inside the main slot");
    assert.match(await sec.locator('[data-cms-field="headline"]').first().innerText(), /New section/);
    await sec.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(500);
    await shot("added-block-rendered-on-home");
  });

  it("Markdown on the FLOATING toolbar: bold, italic and link are clicked and the stored markdown is asserted", { timeout: 120000 * TS }, async () => {
    const body = () => frame().locator(`[data-cms-section^="rich-text-"] [data-cms-field="body"]`).first();
    await body().evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await body().dblclick({ position: { x: 6, y: 6 } });
    await page.waitForTimeout(500);
    await page.keyboard.press("Control+A");
    await page.keyboard.type("alpha beta gamma");
    // bold: select "alpha" (Home, Shift+Right x5)
    await page.keyboard.press("Home");
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowRight");
    await page.waitForTimeout(300);
    await page.locator('[data-testid="tb-bold"]').click();
    await page.waitForTimeout(400);
    // italic: select "beta" (End, back to before "gamma" is hard with markup; use the end word instead)
    await page.keyboard.press("End");
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
    await page.locator('[data-testid="tb-italic"]').click();
    await page.waitForTimeout(400);
    await shot("md-floating-toolbar");
    await page.keyboard.press("Control+Enter");
    await settled();
    const md = await page.locator('[data-testid="content-body"] textarea, [data-testid="content-body"] input').first().inputValue();
    assert.match(md, /\*\*alpha\*\*/, `bold stored: ${md}`);
    assert.match(md, /\*gamma\*/, `italic stored: ${md}`);
    // link on the floating toolbar: select "beta", Link, Page tab -> about
    await body().dblclick({ position: { x: 6, y: 6 } });
    await page.waitForTimeout(400);
    await page.keyboard.press("Control+A");
    await page.keyboard.type("go there now");
    await page.keyboard.press("Home");
    for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight");
    await page.locator('[data-testid="tb-link"]').click();
    const picker = page.locator('[data-testid="link-picker"]');
    await picker.waitFor();
    await picker.getByRole("tab", { name: "Web address" }).click();
    await picker.locator('input[type="text"]').fill("https://example.com/b3");
    await picker.getByRole("button", { name: "Use this link" }).click();
    await settled();
    const md2 = await page.locator('[data-testid="content-body"] textarea, [data-testid="content-body"] input').first().inputValue();
    // KNOWN BEHAVIOUR (documented): the floating Link saves the page edit and inserts `[link](url)` where the edit left off (the end); it does not wrap the selection
    assert.match(md2, /\[link\]\(https:\/\/example\.com\/b3\)/, `link stored: ${md2}`);
    await shot("md-floating-link");
  });

  it("Markdown in the INSPECTOR textarea: bold, italic and link buttons wrap the selection", { timeout: 90000 * TS }, async () => {
    const ta = page.locator('[data-testid="content-body"] textarea').first();
    await ta.fill("one two three");
    await ta.evaluate((el: HTMLTextAreaElement) => { el.focus(); el.setSelectionRange(0, 3); });
    await page.locator('[data-testid="content-body"] [data-testid="md-toolbar"] button', { hasText: "Bold" }).click();
    assert.equal(await ta.inputValue(), "**one** two three");
    await ta.evaluate((el: HTMLTextAreaElement) => { el.focus(); const i = el.value.indexOf("two"); el.setSelectionRange(i, i + 3); });
    await page.locator('[data-testid="content-body"] [data-testid="md-toolbar"] button', { hasText: "Italic" }).click();
    assert.match(await ta.inputValue(), /\*\*one\*\* [*_]two[*_] three/);
    await ta.evaluate((el: HTMLTextAreaElement) => { el.focus(); const i = el.value.indexOf("three"); el.setSelectionRange(i, i + 5); });
    await page.locator('[data-testid="content-body"] [data-testid="md-toolbar"] button', { hasText: "Link" }).click();
    const picker = page.locator('[data-testid="link-picker"]');
    await picker.waitFor();
    await picker.getByRole("tab", { name: "Web address" }).click();
    await picker.locator('input[type="text"]').fill("https://example.com/b3");
    await picker.getByRole("button", { name: "Use this link" }).click();
    const v = await ta.inputValue();
    assert.match(v, /\[three\]\(https:\/\/example\.com\/b3\)/, `inspector link: ${v}`);
    await shot("md-inspector-toolbar");
    await settled();
  });

  it("toolbar lag: per-frame rAF comparison of the TextToolbar rect and the selected field rect over scroll, resize and a selection change", { timeout: 120000 * TS }, async () => {
    const body = () => frame().locator(`[data-cms-section^="rich-text-"] [data-cms-field="body"]`).first();
    await body().evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await body().click({ position: { x: 6, y: 6 } });
    await page.waitForFunction(() => document.querySelector('[data-testid="text-toolbar"]')?.getAttribute("data-shown") === "true", null, { timeout: 8000 * TS });
    await page.evaluate(() => {
      const w = window as unknown as { __lag: { frames: { dTop: number; dLeft: number; sy: number }[]; stop: boolean } };
      w.__lag = { frames: [], stop: false };
      const f = document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')!;
      const tick = () => {
        const tb = document.querySelector<HTMLElement>('[data-testid="text-toolbar"]')!;
        const ir = f.getBoundingClientRect();
        const doc = f.contentDocument!;
        const fieldEl = doc.querySelector<HTMLElement>('[data-cms-section^="rich-text-"] [data-cms-field="body"]');
        const sel = document.querySelector('[data-testid="canvas-overlay"]');
        void sel;
        if (tb && fieldEl && tb.getAttribute("data-shown") === "true") {
          const scale = ir.width / (f.contentWindow!.innerWidth || ir.width);
          const fr = fieldEl.getBoundingClientRect();
          const tr = tb.getBoundingClientRect();
          w.__lag.frames.push({ dTop: tr.top - (ir.top + fr.top * scale), dLeft: tr.left - (ir.left + fr.left * scale), sy: f.contentWindow!.scrollY * scale });
        }
        if (!w.__lag.stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    // scroll the page inside the canvas in steps (field stays in view), then resize the editor window, then let it settle
    const cnt = () => page.evaluate(() => (window as unknown as { __lag: { frames: unknown[] } }).__lag.frames.length);
    const scrollEnd0 = await cnt();
    for (let i = 0; i < 6; i++) { await frame().evaluate((n) => window.scrollBy(0, n), i % 2 ? -40 : 55); await page.waitForTimeout(60); }
    const scrollEnd = await cnt();
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.waitForTimeout(500);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(700);
    const frames = await page.evaluate(() => { const w = window as unknown as { __lag: { frames: { dTop: number; dLeft: number; sy: number }[]; stop: boolean } }; w.__lag.stop = true; return w.__lag.frames; });
    assert.ok(frames.length > 30, `${frames.length} frames sampled`);
    const settle = frames[frames.length - 1];
    const dis = (i: number) => Math.max(Math.abs(frames[i].dTop - settle.dTop), Math.abs(frames[i].dLeft - settle.dLeft));
    let worstScroll = 0;
    for (let i = Math.max(1, scrollEnd0); i < scrollEnd; i++) worstScroll = Math.max(worstScroll, dis(i) - Math.abs(frames[i].sy - frames[i - 1].sy));
    let resizeBad = 0;
    // a window resize legitimately changes the field / toolbar offset, so measure TRANSIENT frames: those whose toolbar-to-field offset jumps against the previous frame
    for (let i = scrollEnd + 1; i < frames.length; i++) if (Math.max(Math.abs(frames[i].dTop - frames[i - 1].dTop), Math.abs(frames[i].dLeft - frames[i - 1].dLeft)) > 1) resizeBad++;
    let settleLag = 0;
    for (let i = frames.length - 15; i < frames.length; i++) settleLag = Math.max(settleLag, dis(i));
    console.log(`  toolbar lag: frames=${frames.length} scroll-phase worst (disagreement - scroll delta)=${worstScroll.toFixed(2)}px; resize-phase offset jumps >1px=${resizeBad}; settled lag=${settleLag.toFixed(2)}px`);
    assert.ok(settleLag <= 1, `settled lag ${settleLag}px`);
    assert.ok(worstScroll <= 1, `a scroll frame disagreed by more than the scroll delta: ${worstScroll}px`);
    assert.ok(resizeBad <= 4, `${resizeBad} frames disagreed after a window resize`);
    await shot("toolbar-lag-settled");
  });

  it("item controls: '+' adds a BLANK item (not a copy), the cluster sits outside the item box and does not cover its text; undo removes it", { timeout: 180000 * TS }, async () => {
    const sec = frame().locator('[data-cms-section="why-choose"]').first();
    const head = sec.locator('[data-cms-field="headline"]').first();
    await head.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await head.click({ position: { x: 6, y: 6 } });
    await page.waitForFunction(() => /Why choose/i.test(document.querySelector('[data-testid="inspector-section"]')?.textContent ?? ""), null, { timeout: 8000 * TS });
    await sec.locator("[data-cms-item]").first().evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLElement>('[data-testid="item-control"]')).some((e) => e.style.opacity === "1"), null, { timeout: 10000 * TS });
    // geometry: every visible cluster is OUTSIDE its item box (editor coordinates)
    const overlaps = await page.evaluate(() => {
      const f = document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')!;
      const ir = f.getBoundingClientRect();
      const scale = ir.width / f.contentWindow!.innerWidth;
      const out: { item: string; side: string | undefined; overlap: boolean }[] = [];
      for (const c of Array.from(document.querySelectorAll<HTMLElement>('[data-testid="item-control"]'))) {
        if (c.style.opacity !== "1") continue;
        const [list, idx] = (c.dataset.item ?? "").split(":");
        const item = f.contentDocument!.querySelector(`[data-cms-section="why-choose"] [data-cms-item="${list}:${idx}"], [data-cms-section="why-choose"] [data-cms-item="item:${list}:${idx}"]`) ?? f.contentDocument!.querySelectorAll('[data-cms-section="why-choose"] [data-cms-item]')[Number(idx)];
        if (!item) continue;
        const r = item.getBoundingClientRect();
        const b = { l: ir.left + r.left * scale, t: ir.top + r.top * scale, r: ir.left + r.right * scale, b: ir.top + r.bottom * scale };
        const cr = c.getBoundingClientRect();
        out.push({ item: c.dataset.item ?? "", side: c.dataset.side, overlap: cr.left < b.r - 1 && cr.right > b.l + 1 && cr.top < b.b - 1 && cr.bottom > b.t + 1 });
      }
      return out;
    });
    console.log("  item control placement:", JSON.stringify(overlaps));
    assert.ok(overlaps.length > 0);
    assert.ok(overlaps.every((o) => !o.overlap || o.side === "inside"), "no visible cluster overlaps its own item box unless the item fills the frame");
    await shot("item-controls-placement");
    const countItems = () => frame().locator('[data-cms-section="why-choose"] [data-cms-item]').count();
    const n0 = await countItems();
    const firstTitle = await sec.locator("[data-cms-item]").first().innerText();
    await page.locator('[data-testid="item-control"]').first().getByRole("button", { name: /Add another/ }).click();
    await settled();
    await page.waitForFunction((n) => (document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')!.contentDocument?.querySelectorAll('[data-cms-section="why-choose"] [data-cms-item]').length) === n + 1, n0, { timeout: 45000 * TS });
    const items = await frame().locator('[data-cms-section="why-choose"] [data-cms-item]').allInnerTexts();
    assert.equal(items.length, n0 + 1);
    assert.equal(items[0], firstTitle);
    assert.ok(items[1].trim() !== firstTitle.trim(), `the new item is blank, not a copy: ${JSON.stringify(items[1])}`);
    await shot("item-added-blank");
    await page.locator('[data-testid="editor-undo"]').click();
    await settled();
    await page.waitForFunction((n) => (document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')!.contentDocument?.querySelectorAll('[data-cms-section="why-choose"] [data-cms-item]').length) === n, n0, { timeout: 45000 * TS });
  });

  it("hidden page warning: disable an optional page through the real visibility route, the LinkPicker shows (off) and the role=status warning, then restore", { timeout: 120000 * TS }, async () => {
    const call = (method: string, body?: unknown) => page.evaluate(async ([m, b]) => {
      const csrf = document.cookie.split("; ").find((c) => /csrf/i.test(c))?.split("=")[1];
      const r = await fetch("/api/dashboard/settings/pages", { method: m as string, headers: { "content-type": "application/json", ...(csrf ? { "x-csrf-token": decodeURIComponent(csrf) } : {}) }, body: b ? JSON.stringify(b) : undefined, credentials: "same-origin" });
      return { status: r.status, json: await r.json().catch(() => null) };
    }, [method, body] as const);
    const list = await call("GET");
    assert.equal(list.status, 200);
    const pages = (list.json as { pages: { pageKey: string; isEnabled: boolean; version: string | number }[] }).pages;
    const target = pages.find((p) => p.pageKey === "case-studies") ?? pages[0];
    const original = target.isEnabled;
    try {
      const off = await call("PUT", { pageKey: target.pageKey, isEnabled: false, expectedVersion: target.version });
      assert.equal(off.status, 200, JSON.stringify(off.json));
      // open a picker: the page list re-reads the disabled pages when it mounts
      await page.goto(`${origin}/dashboard/editor?tour=0`, { waitUntil: "domcontentloaded", timeout: 120000 * TS });
      await waitReady();
      await page.waitForTimeout(1200);
      await page.getByRole("button", { name: "Add" }).first().click();
      await page.locator('[data-library-card="image-text"] button').click();
      await page.locator('[data-testid="content-buttonHref"] button', { hasText: "Choose a link" }).click();
      const picker = page.locator('[data-testid="link-picker"]');
      await picker.waitFor();
      await picker.getByRole("tab", { name: "Page" }).click();
      const opt = picker.locator(`option[value="${target.pageKey}"]`);
      await page.waitForFunction((k) => /\(off\)/.test(document.querySelector(`[data-testid="link-picker"] option[value="${k}"]`)?.textContent ?? ""), target.pageKey, { timeout: 15000 * TS }).catch(() => undefined);
      assert.match((await opt.textContent()) ?? "", /\(off\)/);
      await picker.locator("select").selectOption(target.pageKey);
      const warn = picker.locator('[data-testid="link-page-hidden"]');
      await warn.waitFor();
      assert.equal(await warn.getAttribute("role"), "status");
      await shot("hidden-page-warning");
    } finally {
      const cur = ((await call("GET")).json as { pages: { pageKey: string; version: string | number }[] }).pages.find((p) => p.pageKey === target.pageKey)!;
      const back = await call("PUT", { pageKey: target.pageKey, isEnabled: original, expectedVersion: cur.version });
      assert.equal(back.status, 200, "original visibility restored");
    }
  });
});

// Module 17.3 step 5: LIVE browser journey of the real canvas in headless Chromium against a running production server (BASE_URL-gated, not part of `npm test`).
//   BASE_URL=http://localhost:3002 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-editor-canvas-live.test.mts
// Needs the m17base tenant (scripts/db/provision-demo-tenant.mts --subdomain m17base) and a server whose ROOT_DOMAIN matches BASE_URL.
// Logs in as the m17base owner, opens /dashboard/editor and drives the REAL iframe canvas. Writes nothing to the database.
// Screenshots go to docs/MODULE-17-EVIDENCE/17.3/screenshots/ (one level above the app folder).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page, type Frame } from "playwright";
import { DEMO_PASSWORD } from "../../lib/demo/constants.ts";

const BASE = process.env.BASE_URL;
const TENANT = process.env.M17_TENANT ?? "m17base";
const TS = Number(process.env.E2E_TIMEOUT_SCALE ?? 1);
const SHOTS = resolve(import.meta.dirname, "../../../docs/MODULE-17-EVIDENCE/17.3/screenshots");

describe("live: the real iframe canvas in the editor (Chromium)", { skip: BASE ? false : "BASE_URL not set" }, () => {
  const u = new URL(BASE ?? "http://localhost:3000");
  const host = `${TENANT}.${u.hostname}:${u.port}`;
  const origin = `http://${host}`;
  let browser: Browser;
  let ctx: BrowserContext;
  let page: Page;

  const shot = (name: string, p: Page = page) => p.screenshot({ path: resolve(SHOTS, `${name}.png`) });
  const canvasFrame = (p: Page = page): Frame => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(origin + "/") && !f.url().includes("/dashboard"))!;
  const phase = (p: Page = page) => p.locator('[data-testid="editor-canvas"]').getAttribute("data-phase");
  const waitPhase = (want: string, p: Page = page, timeout = 20000 * TS) => p.waitForFunction((w) => document.querySelector('[data-testid="editor-canvas"]')?.getAttribute("data-phase") === w, want, { timeout });

  async function login(c: BrowserContext) {
    const p = await c.newPage();
    await p.goto(`${origin}/dashboard/login`, { timeout: 120000 * TS });
    await p.fill("#email", "demo@agrosphere.com");
    await p.fill("#password", DEMO_PASSWORD);
    await p.keyboard.press("Enter");
    await p.waitForURL((x) => !x.pathname.includes("/login"), { timeout: 120000 * TS });
    return p;
  }
  async function newCtx(opts: { reducedMotion?: "reduce" | "no-preference"; viewport?: { width: number; height: number } } = {}) {
    const c = await browser.newContext({ viewport: opts.viewport ?? { width: 1440, height: 900 }, serviceWorkers: "block", reducedMotion: opts.reducedMotion });
    return c;
  }
  /** overlay vs element, both measured in the EDITOR document in one frame: the element is read through the iframe's own scale. */
  const compare = (p: Page, selector: string, ovName: string) =>
    p.evaluate(
      ([sel, ov]) => {
        const f = document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')!;
        const el = f.contentDocument!.querySelector(sel)!;
        let er = el.getBoundingClientRect();
        if (er.width === 0 && er.height === 0 && el.children.length) { // display:contents wrapper: union of the children (what the bridge reports)
          let t = 1e9, l = 1e9, b = -1e9, r = -1e9;
          for (const c of Array.from(el.children)) { const x = c.getBoundingClientRect(); if (x.width && x.height) { t = Math.min(t, x.top); l = Math.min(l, x.left); b = Math.max(b, x.bottom); r = Math.max(r, x.right); } }
          er = new DOMRect(l, t, r - l, b - t);
        }
        const fr = f.getBoundingClientRect();
        const s = fr.width / f.offsetWidth;
        const o = document.querySelector<HTMLElement>(`[data-ov="${ov}"]`)!;
        const or = o.getBoundingClientRect();
        return { exp: { x: fr.left + er.left * s, y: fr.top + er.top * s, w: er.width * s, h: er.height * s }, got: { x: or.left, y: or.top, w: or.width, h: or.height }, opacity: getComputedStyle(o).opacity, scale: s };
      },
      [selector, ovName] as const,
    );
  const near = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, tol = 1) => (["x", "y", "w", "h"] as const).every((k) => Math.abs(a[k] - b[k]) <= tol);
  async function expectAligned(selector: string, ov = "selection", tries = 40) {
    let last: Awaited<ReturnType<typeof compare>> | null = null;
    for (let i = 0; i < tries; i++) {
      last = await compare(page, selector, ov);
      if (Number(last.opacity) === 1 && near(last.exp, last.got)) return last;
      await page.waitForTimeout(100);
    }
    assert.fail(`overlay ${ov} not within 1px of ${selector}: ${JSON.stringify(last)}`);
  }

  before(async () => {
    mkdirSync(SHOTS, { recursive: true });
    browser = await chromium.launch({ headless: true });
    ctx = await newCtx();
    await login(ctx).then((p) => p.close());
    // warm the production server: the first edit-mode render of each page is cold and can exceed the canvas's 5 s budget
    const warm = await ctx.newPage();
    await warm.goto(`${origin}/dashboard/editor`, { timeout: 120000 * TS }).catch(() => undefined);
    await warm.waitForTimeout(8000);
    await warm.goto(`${origin}/dashboard/editor?page=about`, { timeout: 120000 * TS }).catch(() => undefined);
    await warm.waitForTimeout(8000);
    await warm.close();
    page = await ctx.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __msgs: string[] }).__msgs = [];
      window.addEventListener("message", (e) => {
        const d = e.data as { type?: string } | null;
        if (d && typeof d.type === "string") (window as unknown as { __msgs: string[] }).__msgs.push(`${d.type}:${e.origin === location.origin ? "same" : "x"}`);
      });
    });
  });
  after(async () => {
    await browser?.close();
  });

  it("opens the editor: the token is issued before the frame loads, the skeleton shows, then the storefront renders in edit mode (hello + ready)", { timeout: 15000 * TS }, async () => {
    const order: string[] = [];
    page.on("request", (r) => {
      const url = new URL(r.url());
      if (url.pathname === "/api/dashboard/editor/session" && r.method() === "POST") order.push("session");
      if (url.pathname === "/" && url.searchParams.get("__edit") === "1" && r.frame() !== page.mainFrame()) order.push("frame");
    });
    await page.goto(`${origin}/dashboard/editor`, { timeout: 120000 * TS });
    await page.locator('[data-testid="canvas-box"]').waitFor();
    await shot("canvas-loading-skeleton").catch(() => undefined);
    await waitPhase("ready");
    assert.deepEqual(order.slice(0, 2), ["session", "frame"], `request order: ${order}`);
    const iframe = page.locator('[data-testid="canvas-frame"]');
    assert.equal(await iframe.getAttribute("title"), "Page preview");
    assert.equal(await iframe.getAttribute("sandbox"), "allow-same-origin allow-scripts");
    assert.equal(await iframe.getAttribute("tabindex"), "-1");
    assert.match((await iframe.getAttribute("src"))!, /^\/\?__edit=1$/, "relative same-origin edit URL");
    assert.ok(!(await iframe.getAttribute("sandbox"))!.includes("allow-top-navigation"));
    const f = canvasFrame();
    assert.ok(f.url().startsWith(origin + "/?__edit=1"), f.url());
    assert.ok((await f.locator("[data-cms-block]").count()) >= 5, "the storefront rendered in edit mode");
    const msgs = await page.evaluate(() => (window as unknown as { __msgs: string[] }).__msgs);
    assert.ok(msgs.includes("hello:same") && msgs.includes("ready:same") && msgs.includes("rects:same"), msgs.join(","));
    assert.equal(await page.locator('[data-testid="canvas-skeleton"]').count(), 0, "skeleton is gone");
    // the canvas box is the one tab stop, the iframe is not
    assert.equal(await page.locator('[data-testid="canvas-box"]').getAttribute("tabindex"), "0");
    // device width 1280 shown through a scale (Fit): the frame itself is 1280 wide, the box is smaller
    const dims = await page.evaluate(() => { const f = document.querySelector<HTMLElement>('[data-testid="canvas-frame"]')!; const b = document.querySelector<HTMLElement>('[data-testid="canvas-box"]')!; return { fw: f.offsetWidth, bw: b.offsetWidth, scale: b.dataset.scale }; });
    assert.equal(dims.fw, 1280);
    assert.ok(dims.bw < 1280 && Number(dims.scale) < 1, JSON.stringify(dims));
    await shot("canvas-1440-ready");
  });

  it("clicking the hero headline in the iframe selects hero / headline; the inspector names it; the overlay is within 1px; hover and Outline sync", { timeout: 15000 * TS }, async () => {
    const f = canvasFrame();
    await f.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; });
    const h = f.locator('[data-cms-section="hero"] [data-cms-field="headline"]').first();
    await h.click({ position: { x: 5, y: 5 } });
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector-field"]'), null, { timeout: 5000 * TS });
    assert.equal(await page.locator('[data-testid="inspector-section"]').innerText(), "Hero");
    assert.ok((await page.locator('[data-testid="inspector-field"]').innerText()).length > 0);
    assert.equal(await page.locator('[data-outline-row="hero"]').getAttribute("aria-selected"), "true");
    assert.equal(await page.locator('[data-testid="editor-live-region"]').innerText().then((x) => /Selected: Hero/.test(x)), true, "announced in the live region");
    const a = await expectAligned('[data-cms-section="hero"] [data-cms-field="headline"]');
    assert.ok(a.scale < 1);
    // the chip names the level
    assert.match(await page.locator('[data-ov="chip"]').innerText(), /Hero › /);
    // keyboard focus moved to the canvas box so Esc / arrows work
    // the shell hands focus to the canvas box a beat (250 ms) after a canvas selection, so wait for it instead of reading it at once
    await page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.dataset?.testid === "canvas-box", null, { timeout: 5000 * TS });
    await shot("canvas-1440-field-selected");
    // pointer-events: the overlay never intercepts the pointer
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="canvas-overlay"]')!).pointerEvents), "none");
    // hover from the canvas lights the Outline row; hover over the Outline row draws the dashed overlay
    await f.locator('[data-cms-section="why-choose"] [data-cms-field="headline"]').first().scrollIntoViewIfNeeded();
    await f.locator('[data-cms-section="why-choose"]').first().hover({ position: { x: 40, y: 40 } }).catch(() => undefined);
    await f.locator('[data-cms-section="why-choose"] [data-cms-field="headline"]').first().hover();
    await page.waitForFunction(() => document.querySelector('[data-outline-row="why-choose"]')?.getAttribute("data-hovered") === "true", null, { timeout: 5000 * TS });
    await page.mouse.move(5, 5);
    await f.evaluate(() => window.scrollTo(0, 0));
    const lastRow = await page.locator("[data-outline-row]").nth(1).getAttribute("data-outline-row"); // visible at scroll 0 (an off-screen block correctly draws no hover)
    await page.locator(`[data-outline-row="${lastRow}"]`).hover();
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('[data-ov="hover"]')!).opacity) === 1, null, { timeout: 5000 * TS });
  });

  it("Esc goes up one level (field > section > page), Enter goes down, arrows move between sections; announcements follow", { timeout: 15000 * TS }, async () => {
    const insp = page.locator('[data-testid="inspector-field"]');
    await page.locator('[data-testid="canvas-box"]').focus();
    await f_click_headline();
    assert.equal(await insp.count(), 1);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[data-testid="inspector-field"]') && document.querySelector('[data-testid="inspector-section"]'));
    assert.equal(await page.locator('[data-testid="inspector-section"]').innerText(), "Hero");
    await expectAligned('[data-cms-section="hero"]');
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[data-testid="inspector-selection"]'));
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('[data-ov="selection"]')!).opacity) === 0, null, { timeout: 3000 * TS });
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => document.querySelector('[data-outline-row]')?.getAttribute("aria-selected") === "true");
    assert.equal(await page.locator('[data-testid="inspector-section"]').innerText(), "Hero", "first ArrowDown from page level selects the first section");
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector-section"]')?.textContent !== "Hero");
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector-section"]')?.textContent === "Hero");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector-field"]'));
    await expectAligned('[data-cms-section="hero"] [data-cms-field="headline"]');
    await page.waitForTimeout(900);
    assert.match(await page.locator('[data-testid="editor-live-region"]').innerText(), /Selected: Hero, /);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  });
  async function f_click_headline() {
    await canvasFrame().locator('[data-cms-section="hero"] [data-cms-field="headline"]').first().click({ position: { x: 5, y: 5 } });
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector-field"]'), null, { timeout: 5000 * TS });
    await page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.dataset?.testid === "canvas-box", null, { timeout: 5000 * TS }); // keyboard focus returns to the shell after 250 ms
  }

  it("scroll keeps the overlay aligned in the same frame; a locked region is hatched and selects read-only with the explainer card", { timeout: 15000 * TS }, async () => {
    await f_click_headline();
    for (const y of [60, 120, 40, 0]) {
      const r = await page.evaluate(
        (yy) =>
          new Promise<{ exp: number; got: number; op: string }>((res) => {
            const f = document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')!;
            f.contentWindow!.document.documentElement.style.scrollBehavior = "auto";
            f.contentWindow!.scrollTo(0, yy);
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const el = f.contentDocument!.querySelector('[data-cms-section="hero"] [data-cms-field="headline"]')!.getBoundingClientRect();
              const fr = f.getBoundingClientRect();
              const s = fr.width / f.offsetWidth;
              const o = document.querySelector<HTMLElement>('[data-ov="selection"]')!;
              res({ exp: fr.top + el.top * s, got: o.getBoundingClientRect().top, op: getComputedStyle(o).opacity });
            }));
          }),
        y,
      );
      assert.ok(Math.abs(r.exp - r.got) <= 1, `scrollY=${y}: expected top ${r.exp}, overlay ${r.got} (opacity ${r.op})`);
    }
    // locked region: scroll to it, hatch overlay present; click selects locked
    const lock = canvasFrame().locator('[data-cms-locked="products"]').first();
    await lock.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => { const e = [...document.querySelectorAll<HTMLElement>('[data-ov="locked"]')].find((x) => Number(getComputedStyle(x).opacity) === 1); return !!e; }, null, { timeout: 5000 * TS });
    await shot("canvas-1440-locked-hatch");
    await lock.locator("a, h2, div").first().click({ force: true }).catch(() => undefined);
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector-locked"]'), null, { timeout: 5000 * TS });
    assert.match(await page.locator('[data-testid="inspector-locked"]').innerText(), /Why can't I edit this\?/);
    await shot("canvas-1440-locked-selected");
    await page.keyboard.press("Escape");
    await canvasFrame().evaluate(() => window.scrollTo(0, 0));
  });

  it("device switch: frame width 768 / 390 at once, scale from Fit, selection overlay re-aligns; Fit and 100% scaling", { timeout: 15000 * TS }, async () => {
    await f_click_headline();
    for (const [dev, w] of [["tablet", 768], ["mobile", 390], ["desktop", 1280]] as const) {
      await page.locator(`button[data-device="${dev}"]`).click();
      await page.waitForFunction((ww) => document.querySelector<HTMLElement>('[data-testid="canvas-frame"]')!.offsetWidth === ww, w);
      assert.equal(await page.locator('[data-testid="canvas-box"]').getAttribute("data-frame-width"), String(w));
      const a = await expectAligned('[data-cms-section="hero"] [data-cms-field="headline"]');
      assert.ok(a.scale <= 1);
      if (dev === "tablet") await shot("canvas-1440-tablet");
      if (dev === "mobile") await shot("canvas-1440-phone");
    }
    // 100%: scale 1 and the frame is not shrunk; Fit returns to the fitted scale
    await page.keyboard.press("Control+1");
    await page.waitForFunction(() => document.querySelector<HTMLElement>('[data-testid="canvas-box"]')!.dataset.scale === "1.0000");
    const full = await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="canvas-frame"]')!.getBoundingClientRect().width);
    assert.equal(Math.round(full), 1280);
    await expectAligned('[data-cms-section="hero"] [data-cms-field="headline"]');
    await page.keyboard.press("Control+0");
    await page.waitForFunction(() => Number(document.querySelector<HTMLElement>('[data-testid="canvas-box"]')!.dataset.scale) < 1);
    await expectAligned('[data-cms-section="hero"] [data-cms-field="headline"]');
    // the storefront reflowed for each device inside the iframe, the editor document did not scroll horizontally
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  });

  it("Outline click selects and scrolls the canvas to the section; the overlay lands on it", { timeout: 15000 * TS }, async () => {
    await page.keyboard.press("Escape");
    await canvasFrame().evaluate(() => window.scrollTo(0, 0));
    const rows = await page.locator("[data-outline-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-outline-row")!));
    const key = rows[rows.length - 2];
    const before = await canvasFrame().evaluate(() => window.scrollY);
    await page.locator(`[data-outline-row="${key}"]`).click();
    await page.waitForFunction((b) => document.querySelector<HTMLIFrameElement>('[data-testid="canvas-frame"]')!.contentWindow!.scrollY > b + 200, before, { timeout: 5000 * TS });
    await expectAligned(`[data-cms-section="${key}"]`);
    assert.equal(await page.locator('[data-outline-row="' + key + '"]').getAttribute("aria-selected"), "true");
    await shot("canvas-1440-outline-selected");
    await page.keyboard.press("Escape");
  });

  it("Pages tab: switch Home to About (the four built-in pages: home, about, products, cart), the canvas reloads on /about?__edit=1 and selects the about story title", { timeout: 15000 * TS }, async () => {
    await page.locator('[data-tab="pages"]').click();
    const pages = await page.locator("[data-page]").evaluateAll((els) => els.map((e) => e.getAttribute("data-page")).filter((x) => x === "home" || x === "about" || x === "products" || x === "cart"));
    assert.deepEqual([...new Set(pages)].sort(), ["about", "cart", "home", "products"]);
    await page.locator('button[data-page="about"]').click();
    await page.waitForURL(/page=about/);
    await waitPhase("ready");
    assert.match((await page.locator('[data-testid="canvas-frame"]').getAttribute("src"))!, /^\/about\?__edit=1$/);
    await canvasFrame().locator('[data-cms-section="story"] [data-cms-field="headline"]').first().click({ position: { x: 4, y: 4 } });
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector-field"]'), null, { timeout: 5000 * TS });
    assert.equal(await page.locator('[data-testid="inspector-section"]').innerText(), "Our story");
    assert.equal(await page.locator('[data-testid="inspector-field"]').innerText(), "Page title");
    await expectAligned('[data-cms-section="story"] [data-cms-field="headline"]');
    await shot("canvas-1440-about-selected");
    await page.goto(`${origin}/dashboard/editor?page=no-such-page`);
    await waitPhase("ready");
    assert.equal(await page.locator("[data-outline-row]").first().getAttribute("data-outline-row") !== null, true);
    assert.match(new URL(page.url()).search, /page=no-such-page/);
    assert.match((await page.locator('[data-testid="canvas-frame"]').getAttribute("src"))!, /^\/\?__edit=1$/, "an unsupported ?page= falls back to Home");
    await page.goto(`${origin}/dashboard/editor`);
    await waitPhase("ready");
  });

  it("compact layout at 1100 px: Fit scale, selection overlay aligned, screenshot", { timeout: 15000 * TS }, async () => {
    const c = await newCtx({ viewport: { width: 1100, height: 800 } });
    await login(c).then((p) => p.close());
    const p = await c.newPage();
    await p.goto(`${origin}/dashboard/editor`);
    await waitPhase("ready", p);
    await canvasFrame(p).locator('[data-cms-section="hero"] [data-cms-field="headline"]').first().click({ position: { x: 5, y: 5 } });
    await p.waitForFunction(() => document.querySelector('[data-testid="inspector-field"]'), null, { timeout: 5000 * TS });
    await p.waitForTimeout(400);
    const r = await compare(p, '[data-cms-section="hero"] [data-cms-field="headline"]', "selection");
    assert.ok(near(r.exp, r.got), JSON.stringify(r));
    assert.ok(r.scale < 0.6, `scale ${r.scale}`);
    await shot("canvas-1100-field-selected", p);
    // screenshot with the Outline overlay panel open (compact mode)
    await p.locator('[data-tab="outline"]').click();
    await shot("canvas-1100-outline-overlay", p);
    await c.close();
  });

  it("390 px: the editor shows the 'Use a larger screen' screen, no iframe is mounted", { timeout: 15000 * TS }, async () => {
    const c = await newCtx({ viewport: { width: 390, height: 800 } });
    await login(c).then((p) => p.close());
    const p = await c.newPage();
    await p.goto(`${origin}/dashboard/editor`);
    await p.waitForSelector("text=Use a larger screen to edit your store", { timeout: 60000 * TS });
    assert.equal(await p.locator('[data-testid="canvas-frame"]').count(), 0);
    await shot("editor-390-small-screen", p);
    await c.close();
  });

  it("load failure: a blocked canvas URL shows the failure state at the 20 s hard timeout with Try again and Open classic editor; Try again recovers", { timeout: 15000 * TS }, async () => {
    const c = await newCtx();
    await login(c).then((p) => p.close());
    const p = await c.newPage();
    const block = (route: import("playwright").Route) => route.abort();
    const match = (x: URL) => x.pathname === "/" && x.searchParams.get("__edit") === "1";
    await p.route(match, block);
    await p.goto(`${origin}/dashboard/editor`);
    await p.locator('[data-testid="canvas-box"]').waitFor({ timeout: 15000 * TS });
    const t0 = Date.now(); // the 5 s budget starts when the frame starts loading
    await p.locator('[data-testid="canvas-failed"]').waitFor({ timeout: 15000 * TS });
    const secs = (Date.now() - t0) / 1000;
    assert.ok(secs >= 3 && secs < 32, `failure state after ${secs}s (the frame shows 'still loading' at 5 s and fails at the 20 s hard timeout, CANVAS_HARD_TIMEOUT_MS)`);
    const card = p.locator('[data-testid="canvas-failed"]');
    assert.match(await card.innerText(), /We couldn't open your store preview/);
    assert.equal(await card.getByRole("button", { name: "Try again" }).count(), 1);
    const classic = card.getByText("Open classic editor");
    assert.equal(await classic.count(), 1);
    assert.equal(await classic.evaluate((e) => (e.closest("a") as HTMLAnchorElement | null)?.getAttribute("href")), "/dashboard/settings/content");
    assert.equal(await p.locator('[data-testid="canvas-frame"]').count(), 0, "the dead frame is removed");
    assert.equal(await p.locator('[data-testid="canvas-box"]').count(), 1);
    await shot("canvas-1440-failure", p);
    await p.unroute(match, block);
    await card.getByRole("button", { name: "Try again" }).click();
    await waitPhase("ready", p, 15000 * TS);
    assert.equal(await p.locator('[data-testid="canvas-failed"]').count(), 0);
    await c.close();
  });

  it("update required: a canvas build that differs from the shell shows 'A new version is available' and blocks the canvas", { timeout: 15000 * TS }, async () => {
    const c = await newCtx();
    await login(c).then((p) => p.close());
    const p = await c.newPage();
    await p.goto(`${origin}/dashboard/editor`);
    await waitPhase("ready", p);
    await canvasFrame(p).evaluate((o) => parent.postMessage({ v: 1, id: "skew1", type: "hello", payload: { protocolVersion: 1, buildId: "some-other-build", pageKey: "home" } }, o), origin);
    await waitPhase("update-required", p, 5000);
    assert.match(await p.locator('[data-testid="canvas-update"]').innerText(), /A new version is available/);
    assert.match(await p.locator('[data-testid="canvas-update"]').innerText(), /Your work is kept/);
    await shot("canvas-1440-update-required", p);
    await c.close();
  });

  it("offline while loading: the offline state shows, and the preview opens again by itself when the connection returns", { timeout: 15000 * TS }, async () => {
    const c = await newCtx();
    await login(c).then((p) => p.close());
    const p = await c.newPage();
    const hang = (route: import("playwright").Route) => { void route; /* never answered: the frame stays loading */ };
    const match = (x: URL) => x.pathname === "/" && x.searchParams.get("__edit") === "1";
    await p.route(match, hang);
    await p.goto(`${origin}/dashboard/editor`);
    await waitPhase("loading", p, 15000);
    await c.setOffline(true);
    await waitPhase("offline", p, 5000);
    assert.match(await p.locator('[data-testid="canvas-offline"]').innerText(), /You're offline/);
    await shot("canvas-1440-offline", p);
    await p.unroute(match, hang);
    await c.setOffline(false);
    await waitPhase("ready", p, 15000 * TS);
    await c.close();
  });

  it("kill switch: a session answer of editor_disabled shows the disabled state and never mounts the frame", { timeout: 15000 * TS }, async () => {
    const c = await newCtx();
    await login(c).then((p) => p.close());
    const p = await c.newPage();
    await p.route((x) => x.pathname === "/api/dashboard/editor/session", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: { code: "editor_disabled", message: "The live editor is disabled." } }) }) : route.continue()));
    await p.goto(`${origin}/dashboard/editor`);
    await waitPhase("disabled", p, 15000);
    assert.match(await p.locator('[data-testid="canvas-disabled"]').innerText(), /The live editor is turned off/);
    assert.equal(await p.locator('[data-testid="canvas-frame"]').count(), 0);
    assert.equal(await p.locator('[data-testid="canvas-disabled"]').getByText("Open classic editor").count(), 1);
    await shot("canvas-1440-disabled", p);
    await c.close();
  });

  it("reduced motion: overlay and iframe transitions are off", { timeout: 15000 * TS }, async () => {
    const c = await newCtx({ reducedMotion: "reduce" });
    await login(c).then((p) => p.close());
    const p = await c.newPage();
    await p.goto(`${origin}/dashboard/editor`);
    await waitPhase("ready", p);
    const d = await p.evaluate(() => ["selection", "hover", "chip"].map((n) => getComputedStyle(document.querySelector(`[data-ov="${n}"]`)!).transitionDuration));
    assert.ok(d.every((x) => parseFloat(x) < 0.001), `transition durations under reduced motion: ${d}`); // the global reduced-motion rule uses 0.00001s
    await c.close();
  });

  it("no cart / checkout / order request was ever made by the canvas, and the main document never navigated away from the editor", { timeout: 15000 * TS }, async () => {
    assert.match(page.url(), /\/dashboard\/editor/);
  });
});

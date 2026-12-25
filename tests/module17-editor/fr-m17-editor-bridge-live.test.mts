// Module 17 step 4 (17.3 EditModeBridge): LIVE browser journey in headless Chromium against a running server (BASE_URL-gated, excluded from `npm test`).
//   BASE_URL=http://localhost:3002 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-editor-bridge-live.test.mts
// Needs the m17base tenant (scripts/db/provision-demo-tenant.mts --subdomain m17base) and a running production server whose ROOT_DOMAIN matches BASE_URL.
// A same-origin harness page (served by Playwright routing at the tenant origin) embeds the edit URL in an iframe and plays the editor's role.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const BASE = process.env.BASE_URL;
const TENANT = process.env.M17_TENANT ?? "m17base";
const TS = Number(process.env.E2E_TIMEOUT_SCALE ?? 1);
describe("live: EditModeBridge in a same-origin iframe (Chromium)", { skip: BASE ? false : "BASE_URL not set" }, async () => {
  const { signEditorToken, EDITOR_COOKIE_NAME } = await import("../../lib/cms/editor-token");
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const u = new URL(BASE ?? "http://localhost:3000");
  const host = `${TENANT}.${u.hostname}:${u.port}`;
  const origin = `http://${host}`;
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { subdomain: TENANT }, select: { id: true } });
  const owner = await withTenantContext(tenant.id, (tx) => tx.user.findFirstOrThrow({ where: { tenantId: tenant.id, email: "demo@agrosphere.com" }, select: { id: true, sessionVersion: true } }));
  const token = signEditorToken(tenant.id, owner.id, owner.sessionVersion);
  const frameHeaders = { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin" };

  const get = (p: string, o: { cookie?: string; headers?: Record<string, string> } = {}) =>
    new Promise<string>((resolve, reject) => {
      const headers: Record<string, string> = { host, accept: "text/html", "accept-encoding": "identity", ...(o.headers ?? {}) };
      if (o.cookie) headers.cookie = o.cookie;
      const r = httpRequest({ host: "127.0.0.1", port: Number(u.port), path: p, method: "GET", headers }, (res) => {
        const ch: Buffer[] = []; res.on("data", (c) => ch.push(c)); res.on("end", () => resolve(Buffer.concat(ch).toString("utf8")));
      });
      r.on("error", reject); r.end();
    });
  const scripts = (html: string) => [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]).sort();

  it("HTML: visitors get no bridge reference and the same script list as before; the editor canvas adds the bridge chunk reference", async () => {
    for (const route of ["/", "/about"]) {
      const visitor = await get(route);
      const visitorForged = await get(`${route}?__edit=1`, { headers: { "x-editor-canvas": "1", ...frameHeaders } });
      const edit = await get(`${route}?__edit=1`, { cookie: `${EDITOR_COOKIE_NAME}=${token}`, headers: frameHeaders });
      for (const h of [visitor, visitorForged]) assert.ok(!/EditModeBridge|data-cms-|editor-bridge|editor-protocol/.test(h), `${route}: visitor HTML references the bridge`);
      assert.deepEqual(scripts(visitorForged), scripts(visitor), `${route}: forged edit request must not change the script list`);
      assert.ok(/data-cms-block/.test(edit), `${route}: edit HTML carries the edit markup`);
      console.log(`  ${route}: visitor script tags=${scripts(visitor).length}, edit script tags=${scripts(edit).length}, visitor bytes=${visitor.length}`);
    }
  });

  let browser: Browser, ctx: BrowserContext, page: Page;
  const bridgeChunks = new Set<string>();
  const requested: string[] = [];
  before(async () => {
    browser = await chromium.launch({ headless: true });
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    await ctx.addCookies([{ name: EDITOR_COOKIE_NAME, value: token, domain: `${TENANT}.${u.hostname}`, path: "/" }]);
    page = await ctx.newPage();
    page.on("response", async (r) => {
      const url = r.url();
      requested.push(url);
      if (/\/_next\/static\/.*\.js/.test(url)) {
        try { if ((await r.text()).includes("data-cms-overlay")) bridgeChunks.add(url); } catch { /* ignore aborted */ }
      }
    });
    await page.route(`${origin}/__other`, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>other</title>" }));
    // harness: plays the editor. Records every message that reaches it with the real event.source / event.origin.
    await page.route((u) => u.host === host && u.pathname.startsWith("/__harness"), (route) => {
      const q = new URL(route.request().url()).searchParams;
      const src = new URL(route.request().url()).pathname.endsWith("-about") ? "/about?__edit=1" : "/?__edit=1"; void q;
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta charset=utf-8><title>harness</title><iframe id="c" src="${src.replace(/"/g, "")}" style="width:1280px;height:800px;border:0"></iframe><iframe id="other" src="/__other" style="width:10px;height:10px"></iframe><script>
          window.msgs=[]; window.addEventListener("message",function(e){var c=document.getElementById("c");window.msgs.push({fromCanvas:e.source===c.contentWindow,origin:e.origin,data:e.data});});
          window.toCanvas=function(m){document.getElementById("c").contentWindow.postMessage(m,location.origin);};
          window.forge=function(m){var o=document.getElementById("other").contentWindow; return o.eval("(function(t,m){t.postMessage(m,location.origin);return 1})")(document.getElementById("c").contentWindow,m);};
        </script>`,
      });
    });
  });
  after(async () => { await browser?.close(); });

  const env = (type: string, payload: unknown) => ({ v: 1, id: "h" + Math.random().toString(36).slice(2, 8), type, payload });
  const msgs = (type?: string) => page.evaluate((t) => (window as unknown as { msgs: Array<{ fromCanvas: boolean; origin: string; data: { type: string; payload: any } }> }).msgs.filter((m) => !t || m.data.type === t), type);
  const canvas = () => page.frames().find((f) => f !== page.mainFrame() && f.url().startsWith(origin + "/") && !f.url().includes("__other") && !f.url().includes("__harness"))!;

  it("hello (with protocol version + buildId) and rects arrive from the canvas window, same origin, with the registry section keys", async () => {
    await page.goto(`${origin}/__harness`);
    await page.waitForFunction(() => (window as unknown as { msgs: unknown[] }).msgs.some((m: any) => m.data?.type === "rects"), null, { timeout: 30000 * TS });
    const hello = (await msgs("hello"))[0];
    assert.ok(hello.fromCanvas && hello.origin === origin);
    assert.equal(hello.data.payload.protocolVersion, 1); assert.equal(hello.data.payload.pageKey, "home"); assert.ok(hello.data.payload.buildId);
    const rects = (await msgs("rects")).at(-1)!.data.payload;
    // The bridge deliberately reports no rect for a block whose boxes are all position:fixed (the global header: a document-coordinate overlay would drift on scroll); it is still a block in the DOM.
    const all = await canvas().evaluate(() => {
      const fixedOnly = (b: Element): boolean => { const boxes: Element[] = []; const walk = (e: Element, d: number) => { for (const c of Array.from(e.children)) { const cs = getComputedStyle(c); if (cs.display === "contents" && d < 4) walk(c, d + 1); else if (cs.display !== "none") boxes.push(c); } }; walk(b, 0); return boxes.length > 0 && boxes.every((x) => getComputedStyle(x).position === "fixed"); };
      return [...document.querySelectorAll("[data-cms-block]")].map((b) => ({ key: b.getAttribute("data-cms-section"), fixed: fixedOnly(b) }));
    });
    assert.ok(all.some((x) => x.key === "header"), "the global header is a block in the DOM");
    const domKeys = all.filter((x) => !x.fixed).map((x) => x.key);
    assert.ok(domKeys.length >= 5, "home has several core blocks in the DOM");
    assert.deepEqual(rects.blocks.map((b: { sectionKey: string }) => b.sectionKey).sort(), [...new Set(domKeys)].sort(), "rects cover exactly the DOM blocks");
    assert.ok(rects.locked.length >= 1, "locked live blocks are reported");
    // geometry: the hero rect equals an independent measurement of the hero's element children in document coordinates (<= 1 px)
    const measured = await canvas().evaluate(() => {
      const b = document.querySelector('[data-cms-section="hero"]')!; let t = 1e9, l = 1e9, bt = -1, r = -1;
      for (const c of b.children) { const x = c.getBoundingClientRect(); if (x.width && x.height) { t = Math.min(t, x.top); l = Math.min(l, x.left); bt = Math.max(bt, x.bottom); r = Math.max(r, x.right); } }
      return { top: t + scrollY, left: l + scrollX, width: r - l, height: bt - t };
    });
    const hero = rects.blocks.find((b: { sectionKey: string }) => b.sectionKey === "hero");
    for (const k of ["top", "left", "width", "height"] as const) assert.ok(Math.abs(hero[k] - measured[k]) <= 1, `hero.${k}: ${hero[k]} vs ${measured[k]}`);
    assert.ok(JSON.stringify(rects).length <= 4096, "rects <= 4 KB");
  });

  it("init handshake: canvas answers ready; unchanged geometry is not re-sent; scrolling sends rects with the new scrollY (rAF-batched, <= 10/s)", async () => {
    const before = (await msgs("rects")).length;
    await page.evaluate((m) => (window as any).toCanvas(m), env("init", { device: "desktop", selection: null, readonly: false }));
    await page.waitForFunction(() => (window as any).msgs.some((m: any) => m.data?.type === "ready"));
    await page.waitForTimeout(600);
    const afterInit = (await msgs("rects")).length;
    assert.ok(afterInit - before <= 1, `init may resend once at most (got ${afterInit - before})`);
    await page.waitForTimeout(800);
    assert.equal((await msgs("rects")).length, afterInit, "idle: no polling, no resends");
    // scroll in 40 steps within ~1 s
    const t0 = (await msgs("rects")).length;
    await canvas().evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; });
    await canvas().evaluate(async () => { for (let i = 1; i <= 40; i++) { window.scrollTo(0, i * 20); await new Promise((r) => setTimeout(r, 15)); } });
    await page.waitForTimeout(400);
    const scrollMsgs = (await msgs("rects")).slice(t0);
    assert.ok(scrollMsgs.length >= 2 && scrollMsgs.length <= 9, `scroll produced ${scrollMsgs.length} rects messages (batched)`);
    await page.waitForFunction(() => { const m = (window as any).msgs.filter((x: any) => x.data?.type === "rects"); return m.length && m[m.length - 1].data.payload.scrollY >= 780; }, null, { timeout: 5000 * TS });
    const finalY = await canvas().evaluate(() => Math.round(scrollY));
    assert.equal((await msgs("rects")).at(-1)!.data.payload.scrollY, finalY, "the last report matches the final scroll position (trailing run)");
    await canvas().evaluate(() => window.scrollTo(0, 0));
  });

  it("click on the hero headline selects {home, hero, headline}; links and buttons never navigate; link clicks become navigate-request", async () => {
    await page.waitForTimeout(300);
    const urlBefore = canvas().url();
    const h1 = canvas().locator('[data-cms-section="hero"] [data-cms-field="headline"]').first();
    await h1.scrollIntoViewIfNeeded();
    await h1.click({ position: { x: 5, y: 5 } });
    await page.waitForFunction(() => (window as any).msgs.some((m: any) => m.data?.type === "select"));
    const sel = (await msgs("select")).at(-1)!;
    assert.ok(sel.fromCanvas); assert.deepEqual(sel.data.payload, { pageKey: "home", sectionKey: "hero", field: "headline" });
    // hover reports
    await h1.hover(); await page.waitForTimeout(200);
    assert.ok((await msgs("hover")).some((m) => m.data.payload.sectionKey === "hero"));
    // every kind of clickable: never navigates / submits / adds to cart
    const reqBefore = requested.length;
    const clickables = canvas().locator('a[href], button, [role="button"], input, summary');
    const n = Math.min(await clickables.count(), 25);
    for (let i = 0; i < n; i++) { try { await clickables.nth(i).click({ timeout: 1500 * TS, force: true, noWaitAfter: true }); } catch { /* hidden/covered elements are fine */ } }
    await page.waitForTimeout(500);
    assert.equal(canvas().url(), urlBefore, "the canvas never navigated");
    assert.equal(page.url(), `${origin}/__harness`);
    const navs = await msgs("navigate-request");
    assert.ok(navs.length >= 1 && navs.every((m) => typeof m.data.payload.href === "string" && m.fromCanvas), `navigate-requests: ${navs.length}`);
    const posts = requested.slice(reqBefore).filter((x) => /\/api\/(cart|checkout)/.test(x));
    assert.equal(posts.length, 0, "no cart/checkout request was made by the clicks");
    // a form submit is intercepted too
    const submitted = await canvas().evaluate(() => { let ev = 0; document.addEventListener("submit", () => ev++); const f = document.querySelector("form"); if (!f) return -1; f.requestSubmit(); return ev; });
    assert.ok(submitted <= 0, "submit handlers of the page never ran");
    assert.equal(canvas().url(), urlBefore);
  });

  it("a locked block click selects {locked}", async () => {
    const el = canvas().locator('[data-cms-locked="products"] a, [data-cms-locked="products"] h2, [data-cms-locked="products"] div').first();
    if (await el.count()) { await el.click({ force: true, timeout: 3000 * TS }).catch(() => {}); await page.waitForTimeout(300); const s = (await msgs("select")).at(-1)!; assert.deepEqual(s.data.payload, { pageKey: "home", locked: "products" }); }
  });

  it("FORGED messages from another same-origin window (not the parent) are ignored; the real parent still works", async () => {
    await canvas().evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; window.scrollTo(0, 0); });
    await page.waitForTimeout(500);
    const readiesBefore = (await msgs("ready")).length;
    const stylesBefore = await canvas().evaluate(() => document.documentElement.getAttribute("style") ?? "");
    await page.evaluate((m) => (window as any).forge(m), env("apply-theme", { vars: { "--primary": "#ff0000" } }));
    await page.evaluate((m) => (window as any).forge(m), env("init", { device: "desktop", selection: { sectionKey: "hero" }, readonly: false }));
    await page.evaluate((m) => (window as any).forge(m), env("scroll-to", { sectionKey: "why-choose" }));
    await page.waitForTimeout(400);
    assert.equal((await msgs("ready")).length, readiesBefore, "no reply to a forged init");
    assert.equal(await canvas().evaluate(() => window.scrollY), 0, "forged scroll-to ignored");
    assert.equal(await canvas().evaluate(() => document.documentElement.style.getPropertyValue("--primary")), "", "forged theme ignored");
    assert.equal(await canvas().evaluate(() => document.documentElement.getAttribute("style") ?? ""), stylesBefore);
    // the genuine parent: theme applies, only for valid tokens
    await page.evaluate((m) => (window as any).toCanvas(m), env("apply-theme", { vars: { "--primary": "#ff0000" } }));
    await page.evaluate((m) => (window as any).toCanvas(m), env("apply-theme", { vars: { "--primary": "red;background:url(//evil)" } }));
    await page.waitForTimeout(300);
    assert.equal(await canvas().evaluate(() => document.documentElement.style.getPropertyValue("--primary")), "#ff0000");
    // scroll-to from the real parent works
    await page.evaluate((m) => (window as any).toCanvas(m), env("scroll-to", { sectionKey: "why-choose" }));
    await page.waitForTimeout(300);
    await page.waitForFunction(() => ((document.querySelector("iframe") as HTMLIFrameElement | null)?.contentWindow?.scrollY ?? 0) > 100, null, { timeout: 8000 * TS }).catch(() => undefined);
    assert.ok((await canvas().evaluate(() => window.scrollY)) > 100, "genuine scroll-to scrolled the canvas");
  });

  it("crafted parent messages (unknown version, __proto__, huge, flood) never crash or corrupt the canvas", async () => {
    await page.evaluate(() => {
      const w = window as any;
      w.toCanvas({ v: 2, id: "x", type: "init", payload: {} });
      w.toCanvas(JSON.parse('{"v":1,"id":"a","type":"select","payload":{"sectionKey":"hero","__proto__":{"polluted":1}}}'));
      w.toCanvas({ v: 1, id: "a", type: "apply-patch", payload: { sectionKey: "hero", field: "headline", value: "x".repeat(70000) } });
      for (let i = 0; i < 3000; i++) w.toCanvas({ v: 1, id: "f" + i, type: "highlight", payload: { sectionKey: "hero" } });
    });
    await page.waitForTimeout(500);
    assert.ok((await msgs("error")).some((m) => m.data.payload.code === "protocol-version"), "unknown version answered with error/protocol-version");
    assert.equal(await canvas().evaluate(() => ({} as any).polluted), undefined);
    assert.equal(await canvas().evaluate(() => document.querySelector('[data-cms-section="hero"] [data-cms-field="headline"]')!.textContent!.length < 400), true, "no text was changed");
    await page.evaluate((m) => (window as any).toCanvas(m), env("measure-request", { sectionKey: "hero" }));
    await page.waitForFunction(() => (window as any).msgs.some((m: any) => m.data?.type === "measure-result"), null, { timeout: 5000 * TS });
  });

  it("refresh is throttled client-side: 6 refresh messages in a row cause at most 1 immediate reload of the canvas document (a reload keeps the edit attributes; an RSC re-fetch lost them)", async () => {
    await page.waitForTimeout(3200);
    let rsc = 0;
    // counts iframe DOCUMENT loads of the canvas (a refresh is a document reload, not an RSC fetch)
    const onReq = (r: { isNavigationRequest(): boolean; frame(): { parentFrame(): unknown } | null; url(): string }) => { if (r.isNavigationRequest() && r.frame()?.parentFrame() && /__edit=1/.test(r.url())) rsc++; };
    page.on("request", onReq);
    await page.evaluate((m) => { for (let i = 0; i < 6; i++) (window as any).toCanvas(m); }, env("refresh", {}));
    await page.waitForTimeout(2500);
    page.off("request", onReq);
    assert.equal(rsc, 1, `canvas document reloads after 6 refresh messages: ${rsc}`);
  });

  it("bundle evidence: the bridge chunk loaded in the canvas; a plain visitor page load requests none of those chunks", async () => {
    assert.ok(bridgeChunks.size >= 1, "the canvas loaded a chunk containing the bridge (data-cms-overlay)");
    console.log("  bridge chunks:", [...bridgeChunks].map((c) => c.replace(/^.*\/_next\//, "/_next/")).join(", "));
    const vctx = await browser.newContext(); const vp = await vctx.newPage(); const vreq: string[] = [];
    vp.on("request", (r) => vreq.push(r.url()));
    for (const route of ["/", "/about"]) { await vp.goto(`${origin}${route}`, { waitUntil: "networkidle", timeout: 30000 * TS }); }
    const bad = vreq.filter((x) => bridgeChunks.has(x));
    assert.deepEqual(bad, [], "visitor loads zero bridge CORE chunks (protocol + DOM bridge)");
    // the only bridge-related bytes a visitor can receive: the tiny client wrapper chunk (Next includes every client component reachable from a page in that page's entry chunks)
    let wrapperBytes = 0; const wrapperChunks: string[] = [];
    for (const url of new Set(vreq.filter((x) => /\/_next\/static\/.*\.js/.test(x)))) {
      const body = await (await vctx.request.get(url)).text();
      assert.ok(!/data-cms-overlay/.test(body), `${url}: bridge core code in a visitor chunk`);
      if (/startBridge/.test(body) && body.length < 2000) { wrapperBytes += body.length; wrapperChunks.push(url.replace(/^.*\//, "")); }
    }
    console.log(`  visitor receives wrapper-only chunks: ${wrapperChunks.join(",") || "none"} (${wrapperBytes} B, never executed)`);
    assert.ok(wrapperBytes <= 1300, "wrapper overhead stays small (two pages, about 580 B each)");
    const visitorJs = vreq.filter((x) => /\/_next\/static\/.*\.js/.test(x)).length;
    console.log(`  visitor JS requests (home+about): ${visitorJs}`);
    assert.ok(!(await vp.content()).includes("data-cms-"), "visitor DOM has no data-cms attributes");
    await vctx.close();
  });

  it("about page: hello reports pageKey about and its section keys", async () => {
    await page.goto(`${origin}/__harness-about`);
    await page.waitForFunction(() => (window as any).msgs.some((m: any) => m.data?.type === "rects"), null, { timeout: 30000 * TS });
    const all = await msgs();
    assert.equal(all.find((m) => m.data.type === "hello")!.data.payload.pageKey, "about");
    assert.ok(all.every((m) => m.fromCanvas && m.origin === origin));
    const keys = all.filter((m) => m.data.type === "rects").at(-1)!.data.payload.blocks.map((b: { sectionKey: string }) => b.sectionKey);
    assert.ok(keys.includes("story"), `about keys: ${keys}`);
  });
});

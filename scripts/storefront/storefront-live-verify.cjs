// Live verification of the SF-C shell on a rebuilt storefront. Usage:
//   node scripts/storefront/storefront-live-verify.cjs http://sflite.localhost:3300 sflite [--only drawer,mega,search,newsletter,policies,bar,hero,kbd,inp]
// Prints one JSON line per check: {check, ok, detail}. Screenshots: docs/storefront-shots/live-<check>-<tag>.png. Uses withBrowserLock (1 Chromium).
// Rate-limit check (newsletter) consumes the per-IP newsletter allowance (5 / 15 min) on purpose.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const path = require("path");
const fs = require("fs");
const BASE = process.argv[2];
const TAG = process.argv[3] || "tenant";
const oi = process.argv.indexOf("--only");
const ONLY = oi > 0 ? process.argv[oi + 1].split(",") : ["hero", "bar", "drawer", "mega", "search", "kbd", "newsletter", "policies", "inp", "footer"];
const OUT = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const report = (check, ok, detail) => { const r = { check, ok, detail }; results.push(r); console.log(JSON.stringify(r)); };
const shot = (page, name, opts) => page.screenshot({ path: path.join(OUT, `live-${name}-${TAG}.png`), ...(opts || {}) });
const INIT = `(() => { window.__cls = 0; window.__ev = []; window.__shifts = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__shifts.push({ v: +e.value.toFixed(4), t: Math.round(e.startTime), src: (e.sources || []).map((x) => (x.node ? x.node.nodeName + '.' + String(x.node.className || '').slice(0, 40) : '?') + ' ' + JSON.stringify(x.previousRect) + '>' + JSON.stringify(x.currentRect)) }); } }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__ev.push({ n: e.name, d: Math.round(e.duration) }); }).observe({ type: 'event', durationThreshold: 16, buffered: true }); })();`;
const vis = (page, sel) => page.locator(sel).locator("visible=true").first();
const active = (page) => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}|${a.getAttribute("aria-label") || ""}|${(a.textContent || "").trim().slice(0, 30)}|inDialog:${!!a.closest('[role="dialog"]')}` : "none"; });

// the shared dev box (Redis/Neon timeouts while 4 agents run) sometimes answers 503 "temporarily unavailable": retry the navigation, never judge a page on it
async function go(page, url, opts) {
  for (let i = 0; i < 5; i++) {
    const r = await page.goto(url, { waitUntil: "load", timeout: 60000, ...(opts || {}) });
    if (r && r.status() < 500) return r;
    await page.waitForTimeout(3000);
  }
  return page.goto(url, { waitUntil: "load" });
}

async function newPage(browser, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h || 900 } });
  await ctx.addInitScript(INIT);
  return { ctx, page: await ctx.newPage() };
}

(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();

    if (ONLY.includes("hero")) {
      for (const w of [1440, 390]) {
        const { ctx, page } = await newPage(browser, w, w < 600 ? 800 : 900);
        await go(page, BASE + "/");
        await page.waitForTimeout(1200);
        const h1 = await page.locator("h1").first().innerText();
        const heroImg = await page.evaluate(() => { const i = document.querySelector("main section img[fetchpriority=high]"); return i ? { src: i.currentSrc.split("/").pop(), naturalW: i.naturalWidth } : null; });
        const preloadLinks = await page.evaluate(() => [...document.querySelectorAll('link[rel=preload][as=image]')].map((l) => (l.getAttribute("imagesrcset") || l.href).slice(0, 70)));
        const preloads = preloadLinks.length;
        const clsNow = await page.evaluate(() => window.__cls);
        const shifts = await page.evaluate(() => window.__shifts); // BEFORE any full-page screenshot (it resizes the viewport and would count as a shift)
        const facts = await page.locator("main section").first().locator("ul li").allInnerTexts();
        const cards = await page.locator("main section").first().locator('a[href^="/products/"] img').count();
        await shot(page, `hero-${w}`);
        report(`hero-${w}`, !!h1 && !!heroImg && clsNow < 0.001, { h1, heroImg, imagePreloads: preloads, shifts, preloadLinks, facts, productCards: cards, cls: clsNow });
        await ctx.close();
      }
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, javaScriptEnabled: false });
      const p2 = await c2.newPage();
      await p2.goto(BASE + "/", { waitUntil: "load" });
      const noJsH1 = await p2.locator("h1").first().isVisible().catch(() => false);
      await shot(p2, "nojs-1280");
      report("hero-no-js", noJsH1, { h1Visible: noJsH1, text: noJsH1 ? await p2.locator("h1").first().innerText() : null });
      await c2.close();
    }

    if (ONLY.includes("bar")) {
      const { ctx, page } = await newPage(browser, 1280);
      await go(page, BASE + "/");
      await page.waitForTimeout(800);
      const bar = page.locator("[data-sf-bar]");
      const has = (await bar.count()) > 0;
      const text = has ? await bar.first().innerText() : null;
      const hdrTop0 = await page.evaluate(() => document.querySelector("header")?.getBoundingClientRect().top ?? null);
      await page.evaluate(() => window.scrollTo(0, 900)); await page.waitForTimeout(600);
      const hdrTop1 = await page.evaluate(() => document.querySelector("header")?.getBoundingClientRect().top ?? null);
      const barTop = has ? await bar.first().evaluate((e) => e.getBoundingClientRect().top) : null;
      await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
      await shot(page, "bar");
      report("announcement-bar", true, { present: has, text, headerTopBefore: hdrTop0, headerTopAfterScroll: hdrTop1, barTop, role: has ? await bar.first().getAttribute("role") : null, cls: await page.evaluate(() => window.__cls) });
      await ctx.close();
    }

    if (ONLY.includes("drawer") || ONLY.includes("kbd") || ONLY.includes("mega") || ONLY.includes("search") || ONLY.includes("inp")) {
      const { ctx, page } = await newPage(browser, 1440);
      await go(page, BASE + "/products");
      await page.waitForTimeout(1500);
      const cartBtn = () => vis(page, 'button[aria-label^="Cart"]');
      if (ONLY.includes("drawer")) {
        const add = vis(page, 'button[aria-label^="Add "][aria-label$=" to cart"]');
        const canAdd = await add.count();
        if (canAdd) { await add.click().catch(() => {}); for (let i = 0; i < 30; i++) { await page.waitForTimeout(500); const b = await cartBtn().innerText().catch(() => ""); if (/[1-9]/.test(b)) break; } }
        const before = await page.evaluate(() => window.__cls);
        await cartBtn().focus(); await page.keyboard.press("Enter");
        const dlg = page.getByRole("dialog", { name: /cart/i });
        const opened = await dlg.waitFor({ timeout: 8000 }).then(() => true, () => false);
        for (let i = 0; i < 24 && (await dlg.locator("ul[aria-hidden=true]").count()); i++) await page.waitForTimeout(500);
        const lines = await dlg.locator("ul:not([aria-hidden]) li").count().catch(() => -1);
        const focusIn = await active(page);
        await shot(page, "drawer");
        const tabs = [];
        for (let i = 0; i < 10; i++) { await page.keyboard.press("Tab"); { const a = await active(page); tabs.push(a.includes("inDialog:true") || a.startsWith("BODY") || a.startsWith("SPAN||")); }; }
        await page.keyboard.press("Escape"); await page.waitForTimeout(600);
        const closed = (await dlg.count()) === 0;
        const returned = await active(page);
        report("drawer-open-esc-focus", opened && closed && tabs.every(Boolean) && returned.includes("Cart"), { added: !!canAdd, opened, lines, focusAfterOpen: focusIn, tabStaysInDialog: tabs.every(Boolean), closedByEsc: closed, focusAfterClose: returned, cls: +(await page.evaluate(() => window.__cls) - before).toFixed(5) });
        // remove
        await cartBtn().click(); await dlg.waitFor({ timeout: 8000 }).catch(() => {});
        for (let i = 0; i < 24 && (await dlg.locator("ul[aria-hidden=true]").count()); i++) await page.waitForTimeout(500);
        const n0 = await dlg.locator("ul:not([aria-hidden]) li").count().catch(() => 0);
        const rm = dlg.locator('button[aria-label^="Remove"]').first();
        let n1 = n0;
        if (await rm.count()) { await rm.click(); await page.waitForTimeout(4000); n1 = await dlg.locator("ul:not([aria-hidden]) li").count().catch(() => 0); }
        await shot(page, "drawer-after-remove");
        report("drawer-remove", n0 > 0 && n1 < n0, { linesBefore: n0, linesAfter: n1, badge: await cartBtn().innerText().catch(() => "?") });
        await page.keyboard.press("Escape"); await page.waitForTimeout(400);
      }
      if (ONLY.includes("mega") || ONLY.includes("kbd")) {
        await go(page, BASE + "/"); await page.waitForTimeout(1200);
        const link = page.locator('nav[aria-label="Main"] a[href="/products"]').first();
        await link.hover(); await page.waitForTimeout(500);
        const panel = page.locator('[aria-label="Product categories"]').first();
        const shown = await panel.isVisible();
        const items = shown ? await panel.locator("a").allInnerTexts() : [];
        const colour = shown ? await panel.locator("a").nth(1).evaluate((e) => getComputedStyle(e).color) : null;
        await shot(page, "mega", { clip: { x: 0, y: 0, width: 1440, height: 460 } });
        await page.mouse.move(5, 700); await page.waitForTimeout(400);
        const hiddenAfter = !(await panel.isVisible());
        await link.focus(); await page.keyboard.press("Tab"); await page.waitForTimeout(300);
        const kbdOpen = await panel.isVisible(); const focusIn = await active(page);
        await page.keyboard.press("Escape"); await page.waitForTimeout(300);
        const kbdClosed = !(await panel.isVisible());
        report("mega-menu", shown && hiddenAfter && kbdOpen && kbdClosed, { hoverShown: shown, categories: items, linkColour: colour, hidesOnLeave: hiddenAfter, opensOnFocus: kbdOpen, focusMovedTo: focusIn, escCloses: kbdClosed });
      }
      if (ONLY.includes("search") || ONLY.includes("kbd")) {
        await go(page, BASE + "/"); await page.waitForTimeout(1200);
        const sbtn = vis(page, 'button[aria-label="Search products"]');
        await sbtn.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
        const empty = await page.locator('[role="option"]').allInnerTexts();
        const term = ((await page.evaluate(() => document.querySelector("h3, h2")?.textContent)) || "crop").toString();
        const q = (await page.evaluate(async (b) => { const h = await (await fetch(b + "/products")).text(); const m = h.match(/Add ([A-Za-z0-9 ]+?) to cart/); return m ? m[1].split(" ")[0] : "crop"; }, BASE)) || term;
        await page.keyboard.type(q, { delay: 60 }); await page.waitForTimeout(1500);
        const opts = await page.locator('[role="option"]').allInnerTexts();
        await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
        const ad = await page.locator('[role="combobox"]').getAttribute("aria-activedescendant");
        const sel = await page.locator('[role="option"][aria-selected="true"]').innerText().catch(() => null);
        await shot(page, "search");
        await page.keyboard.press("Enter"); await page.waitForTimeout(2500);
        const url = page.url();
        report("search-keyboard", !!ad && url !== BASE + "/", { emptyStateOptions: empty.map((s) => s.replace(/\n/g, " ")).slice(0, 8), optionsForProductWord: opts.map((s) => s.replace(/\n/g, " ")), activedescendant: ad, selected: sel, navigatedTo: url });
        await go(page, BASE + "/"); await page.waitForTimeout(800);
        await vis(page, 'button[aria-label="Search products"]').click(); await page.waitForTimeout(500); await page.keyboard.press("Escape"); await page.waitForTimeout(400);
        report("search-esc-focus-return", (await active(page)).includes("Search products"), { focusAfterEsc: await active(page) });
      }
      if (ONLY.includes("inp")) {
        const ev = await page.evaluate(() => window.__ev);
        const max = ev.reduce((m, e) => Math.max(m, e.d), 0);
        report("inp-observed", max < 200, { interactions: ev.length, maxDurationMs: max, worst: ev.sort((a, b) => b.d - a.d).slice(0, 5) });
      }
      await ctx.close();
    }

    if (ONLY.includes("newsletter")) {
      const { ctx, page } = await newPage(browser, 1280);
      await go(page, BASE + "/policies/privacy"); await page.waitForTimeout(1000);
      const form = page.locator("footer form").first();
      await form.scrollIntoViewIfNeeded();
      const heightOf = () => page.evaluate(() => document.querySelector("footer").getBoundingClientRect().height);
      const h0 = await heightOf();
      await form.locator('input[type="email"]').fill("nobody@example.invalid");
      await form.locator('button[type="submit"]').click(); await page.waitForTimeout(400);
      const errTxt = await form.locator('[role="status"]').innerText();
      const h1 = await heightOf();
      await form.locator('input[type="checkbox"]').check();
      await form.locator('button[type="submit"]').click();
      let okTxt = "";
      for (let i = 0; i < 20 && !okTxt; i++) { await page.waitForTimeout(500); okTxt = await form.locator('[role="status"]').innerText(); }
      const h2 = await heightOf();
      await shot(page, "newsletter-footer", { clip: undefined });
      const cls = await page.evaluate(() => window.__cls);
      report("newsletter-error-and-success", /agree/i.test(errTxt) && okTxt.length > 0, { noConsentMessage: errTxt, successMessage: okTxt, footerHeightPx: [h0, h1, h2], cls });
      // rate limit: fresh contexts share the IP; hit the endpoint directly with distinct emails
      const codes = [];
      for (let i = 0; i < 7; i++) { codes.push(await page.evaluate(async (i) => { const r = await fetch("/api/storefront/newsletter", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `rl${Date.now()}${i}@example.invalid`, consent: true, website: "" }) }); return r.status; }, i)); }
      report("newsletter-rate-limit", codes.includes(429), { statuses: codes });
      await ctx.close();
    }

    if (ONLY.includes("policies")) {
      const { ctx, page } = await newPage(browser, 1280);
      for (const p of ["/policies/privacy", "/policies/terms", "/returns"]) {
        const r = await go(page, BASE + p);
        await page.waitForTimeout(600);
        const h1 = await page.locator("h1").first().innerText();
        const body = (await page.locator("main").innerText()).slice(0, 260).replace(/\n/g, " ");
        await shot(page, "policy" + p.replace(/\//g, "-"));
        report("policy" + p, r.status() === 200 && /privacy|terms|shipping/i.test(h1), { status: r.status(), h1, body });
      }
      const links = await page.locator("footer a").evaluateAll((as) => as.map((a) => a.getAttribute("href")).filter((h) => h && h.startsWith("/")));
      const bad = [];
      for (const h of [...new Set(links.map((h) => h.split("#")[0]).filter(Boolean))]) { const r = await page.request.get(BASE + h); if (r.status() >= 400) bad.push(h + ":" + r.status()); }
      report("footer-links-resolve", bad.length === 0, { checked: links.length, broken: bad });
      await ctx.close();
    }
    if (ONLY.includes("footer")) {
      for (const w of [1440, 390]) {
        const { ctx, page } = await newPage(browser, w, w < 600 ? 800 : 900);
        const hs = [];
        for (const pth of ["/returns", "/cart", "/policies/terms"]) {
          await go(page, BASE + pth); await page.waitForTimeout(1200);
          hs.push(await page.evaluate(() => { const f = document.querySelector("footer"); const hidden = [...f.querySelectorAll("*")].filter((e) => getComputedStyle(e).opacity === "0" && e.getClientRects().length).length; return { footerH: Math.round(f.getBoundingClientRect().height), hiddenChildren: hidden, hOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; }));
          if (pth === "/returns") await shot(page, `footer-fullpage-${w}`, { fullPage: true });
        }
        report(`footer-${w}`, hs.every((x) => x.hiddenChildren === 0), { perPage: hs });
        await ctx.close();
      }
    }
    await browser.close();
  });
  fs.writeFileSync(path.join(OUT, `live-verify-${TAG}.json`), JSON.stringify(results, null, 1));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length} checks, ${failed.length} failed`);
  process.exit(0);
})();

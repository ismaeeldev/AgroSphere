// Navbar browser matrix (storefront + marketing): Chromium/Firefox/WebKit, dark, RTL, touch, custom logo, mobile menus.
// Usage: MK=http://localhost:3300/ ST=http://demo.localhost:3300/ ONLY=chromium node scripts/dev/nav-browser-matrix.cjs   (needs a running server; never commit credentials)
// Cross-browser / dark / RTL / touch / custom-logo / mobile-menu matrix for both navbars.
// env: MK (marketing origin), ST (store origin), ONLY (optional filter: browser name)
const path = require("path");
const root = path.join(__dirname, "..", "..");
const pw = require(path.join(root, "node_modules/playwright"));
const { withBrowserLock } = require(path.join(root, "scripts/dev/browserlock.cjs"));
const MK = process.env.MK || "http://localhost:3000/";
const ST = process.env.ST || "http://demo.localhost:3000/";
const out = require("os").tmpdir();
const bad = [], notes = [];
const chk = (c, m) => { if (!c) bad.push(m); };
const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const parse = (c) => (c.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
const contrast = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

async function settledChecks(page, tag, site) {
  await page.evaluate(() => scrollTo(0, 900)); await page.waitForFunction(() => scrollY > 880 && Number(document.querySelector("header.sf-nav").style.getPropertyValue("--nav-p")) > 0.995, null, { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(600);
  const g = await page.evaluate(() => {
    const h = document.querySelector("header.sf-nav");
    const pill = h.querySelector(".sf-nav-pill"); const pr = pill.getBoundingClientRect();
    const els = [...h.querySelectorAll("a,img,svg")].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 4 && r.height > 4 && cs.visibility !== "hidden" && cs.display !== "none" && r.top < 80 && !e.closest("[hidden]") && !e.closest(".sf-mega") && !e.closest("ul"); });
    let minL = 1e9, maxR = 0; for (const e of els) { const r = e.getBoundingClientRect(); minL = Math.min(minL, r.left); maxR = Math.max(maxR, r.right); }
    const link = h.querySelector("nav a, nav button, header a");
    const toRgb = (c) => { const cv = document.createElement("canvas"); cv.width = cv.height = 1; const x = cv.getContext("2d"); x.clearRect(0, 0, 1, 1); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; };
    const bg = toRgb(getComputedStyle(pill).backgroundColor); const fg = link ? toRgb(getComputedStyle(link).color) : "rgb(0,0,0)";
    return { pillL: pr.left, pillR: pr.right, minL, maxR, op: getComputedStyle(pill).opacity, barOp: getComputedStyle(h.querySelector(".sf-nav-bar")).opacity, ox: document.documentElement.scrollWidth > document.documentElement.clientWidth, bg, fg, rtl: document.documentElement.dir === "rtl" };
  });
  chk(Math.abs(Number(g.op) - 1) < 0.02 && Number(g.barOp) < 0.02, `${tag}: morph not settled (pill ${g.op}, bar ${g.barOp})`);
  chk(g.minL - g.pillL >= 2 && g.pillR - g.maxR >= 2, `${tag}: content outside capsule (L ${Math.round(g.minL - g.pillL)}, R ${Math.round(g.pillR - g.maxR)})`);
  chk(!g.ox, `${tag}: horizontal overflow`);
  const c = contrast(parse(g.bg), parse(g.fg));
  chk(c >= 3, `${tag}: low contrast ${c.toFixed(2)} (bg ${g.bg}, fg ${g.fg})`);
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForFunction(() => scrollY < 2 && Number(document.querySelector("header.sf-nav").style.getPropertyValue("--nav-p")) < 0.005, null, { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(500);
  const back = await page.evaluate(() => Number(getComputedStyle(document.querySelector("header.sf-nav .sf-nav-pill")).opacity));
  chk(back < 0.03, `${tag}: capsule did not return to top state (${back})`);
}

async function desktopMenu(page, tag, site, touch) {
  const sel = site === "marketing" ? "header nav[aria-label='Main'] button[aria-expanded]" : "header nav[aria-label='Main'] a[href='/products']";
  const t = page.locator(sel).first();
  if (!(await t.isVisible().catch(() => false))) return;
  await page.evaluate(() => scrollTo(0, 900)); await page.waitForTimeout(1000);
  if (touch) await t.tap(); else { const b = await t.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); }
  await page.waitForTimeout(700);
  const info = await page.evaluate((site) => {
    const h = document.querySelector("header.sf-nav");
    const p = site === "marketing" ? h.querySelector("nav button[aria-expanded]").parentElement.querySelector("ul")?.closest("div[id]") : h.querySelector(".sf-mega");
    if (!p) return null; const r = p.getBoundingClientRect(); const cs = getComputedStyle(p);
    return { vis: cs.visibility !== "hidden" && !p.hidden && cs.opacity !== "0", l: r.left, r: r.right, vw: innerWidth, pillOp: Number(getComputedStyle(h.querySelector(".sf-nav-pill")).opacity) };
  }, site);
  if (touch && site === "store") { notes.push(`${tag}: store Products link on touch navigates (no hover mega) - expected`); return; }
  chk(info && info.vis, `${tag}: mega/dropdown not visible`);
  if (info) { chk(info.l >= 0 && info.r <= info.vw, `${tag}: panel outside viewport`); chk(info.pillOp > 0.95, `${tag}: capsule lost while open`); }
  const tile = site === "marketing" ? page.locator("header nav button[aria-expanded]").first().locator("xpath=..").locator("ul a").first() : page.locator("header .sf-mega a").nth(2);
  const href = await tile.getAttribute("href");
  if (touch) await tile.tap({ timeout: 8000 }).catch((e) => bad.push(`${tag}: tile tap failed ${e.message.slice(0, 50)}`));
  else { const tb = await tile.boundingBox(); if (tb) await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 12 }); await tile.click({ timeout: 30000, noWaitAfter: true }).catch((e) => bad.push(`${tag}: tile click failed ${e.message.slice(0, 50)}`)); }
  await page.waitForURL((u) => u.pathname !== "/", { timeout: 90000 }).catch(() => null);
  chk(href && new URL(page.url()).pathname.startsWith(href.split("?")[0]), `${tag}: tile did not navigate (${href} -> ${page.url()})`);
}

async function mobileMenu(page, tag, site) {
  const trigger = site === "marketing" ? page.locator("header button[aria-label*='menu' i], header button[aria-haspopup='dialog']").first() : page.locator("header button[aria-label='Open menu']").first();
  await trigger.tap().catch(async () => trigger.click());
  await page.waitForTimeout(900);
  const m = await page.evaluate(() => {
    const h = document.querySelector("header.sf-nav");
    const dlg = document.querySelector("#storefront-mobile-menu") || document.querySelector("[role='dialog']");
    const links = dlg ? [...dlg.querySelectorAll("a")].filter((a) => a.getBoundingClientRect().width > 0) : [];
    const small = links.filter((a) => a.getBoundingClientRect().height < 40).length;
    return { hasDialog: !!dlg, links: links.length, small, pill: Number(getComputedStyle(h.querySelector(".sf-nav-pill")).opacity), bar: Number(getComputedStyle(h.querySelector(".sf-nav-bar")).opacity), ox: document.documentElement.scrollWidth > document.documentElement.clientWidth, lock: h.dataset.navLock };
  });
  chk(m.hasDialog && m.links >= 4, `${tag}: mobile menu has ${m.links} links`);
  chk(m.small === 0, `${tag}: ${m.small} mobile links smaller than 40px tall`);
  chk(m.pill < 0.05 && m.bar > 0.95, `${tag}: bar not forced to full width while menu open (pill ${m.pill}, bar ${m.bar})`);
  chk(!m.ox, `${tag}: overflow with menu open`);
  await page.screenshot({ path: `${out}/mx-${tag.replace(/[^a-z0-9]+/gi, "_")}-menu.png` });
  await page.keyboard.press("Escape"); await page.waitForTimeout(800);
  const closed = await page.evaluate(() => { const d = document.querySelector("[role='dialog']"); return !d || getComputedStyle(d).visibility === "hidden" || d.getAttribute("data-closed") !== null || d.hidden; });
  if (!closed) { const x = page.locator("[role='dialog'] button[aria-label*='close' i], [role='dialog'] button:has-text('Close')").first(); await x.click().catch(() => {}); await page.waitForTimeout(600); }
}

async function logoCase(page, tag) {
  const r = await page.evaluate(() => {
    const a = document.querySelector("header.sf-nav a[href='/']"); if (!a) return null;
    const c = document.createElement("canvas"); c.width = 900; c.height = 200; const x = c.getContext("2d"); x.fillStyle = "#0a5"; x.fillRect(0, 0, 900, 200); x.fillStyle = "#fff"; x.font = "120px sans-serif"; x.fillText("WIDE LOGO", 20, 140);
    const img = document.createElement("img"); img.src = c.toDataURL(); img.alt = "Wide logo"; img.className = "h-9 w-auto max-w-[140px] sm:max-w-[180px] object-contain";
    a.replaceChildren(img); return true;
  });
  if (!r) return;
  await page.waitForTimeout(500);
  const m = await page.evaluate(() => { const h = document.querySelector("header.sf-nav"); const a = h.querySelector("a[href='/']").getBoundingClientRect(); const nav = h.querySelector("nav[aria-label='Main']"); const n = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null; return { aR: a.right, nL: n ? n.left : null, w: a.width, ox: document.documentElement.scrollWidth > document.documentElement.clientWidth }; });
  chk(!m.ox && m.w <= 190 && (m.nL === null || m.aR <= m.nL + 1), `${tag}: custom wide logo breaks layout ${JSON.stringify(m)}`);
}

async function runConfig(browserType, name, ctxOpts, label) {
  const browser = await browserType.launch();
  for (const w of label.widths) {
    for (const [site, url] of [["marketing", MK], ["store", ST]]) {
      const tag = `${name}/${label.id}/${site}@${w}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: label.h || 800 }, ...ctxOpts });
      const page = await ctx.newPage();
      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180000 });
        await page.waitForFunction(() => document.querySelector("header.sf-nav")?.style.getPropertyValue("--nav-p") !== "", null, { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(1500);
        if (label.rtl) await page.evaluate(() => { document.documentElement.dir = "rtl"; });
        await settledChecks(page, tag, site);
        if (w >= 1280) await desktopMenu(page, tag, site, !!ctxOpts.hasTouch);
        if (w <= 430) { await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180000 }); await page.waitForTimeout(2000); await mobileMenu(page, tag, site); }
        if (site === "store" && label.logo) { await page.goto(url, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2000); await logoCase(page, tag); }
      } catch (e) { bad.push(`${tag}: ERROR ${e.message.slice(0, 120)}`); }
      await ctx.close();
    }
  }
  await browser.close();
}

(async () => {
  await withBrowserLock(async () => {
    const only = process.env.ONLY;
    const plan = [
      ["chromium", pw.chromium, {}, { id: "light", widths: [1920, 1280, 390], logo: true }],
      ["chromium", pw.chromium, { colorScheme: "dark" }, { id: "dark", widths: [1440, 390] }],
      ["chromium", pw.chromium, { locale: "ar" }, { id: "rtl", widths: [1440, 390], rtl: true }],
      ["chromium", pw.chromium, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, { id: "touch-phone", widths: [390] }],
      ["chromium", pw.chromium, { hasTouch: true }, { id: "touch-tablet-landscape", widths: [1366], h: 1024 }],
      ["firefox", pw.firefox, {}, { id: "light", widths: [1440, 390] }],
      ["webkit", pw.webkit, {}, { id: "light", widths: [1440, 390] }],
      ["webkit", pw.webkit, { hasTouch: true, isMobile: true }, { id: "touch-phone", widths: [390] }],
    ].filter((p) => !only || p[0] === only);
    for (const [name, type, opts, label] of plan) { console.log("== " + name + "/" + label.id); await runConfig(type, name, opts, label); }
  });
  console.log(notes.join("\n"));
  console.log(bad.length ? "PROBLEMS:\n" + bad.join("\n") : "ALL OK");
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });

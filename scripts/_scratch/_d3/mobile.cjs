const { chromium, withBrowserLock, rec, ownerLoginApi } = require("./lib.cjs");
const fs = require("fs");
const STATE = process.env.D3_STATE_FILE; // customer cookie json (outside repo)
const SHOT = process.env.D3_SHOTS;
async function audit(page, label, shot) {
  await page.waitForTimeout(1800);
  const r = await page.evaluate(() => {
    const vw = innerWidth; const sw = document.documentElement.scrollWidth;
    const off = [];
    for (const el of document.querySelectorAll("body *")) {
      const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed") continue;
      const b = el.getBoundingClientRect(); if (b.width === 0 || b.height === 0) continue;
      if (b.right > vw + 1 && !el.closest("[class*=overflow-x],[style*=overflow],table,pre,.overflow-x-auto,[data-radix-scroll-area-viewport]")) {
        // ignore if an ancestor clips
        let p = el.parentElement, clipped = false; while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") { clipped = true; break; } p = p.parentElement; }
        if (!clipped) off.push(el.tagName + "." + String(el.className).slice(0, 50) + " right=" + Math.round(b.right));
      }
    }
    const fixed = [...document.querySelectorAll("body *")].filter((el) => getComputedStyle(el).position === "fixed" && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none").map((el) => ({ n: (el.getAttribute("aria-label") || el.tagName + "." + String(el.className).slice(0, 30)), b: el.getBoundingClientRect() }));
    const overlaps = [];
    for (let i = 0; i < fixed.length; i++) for (let j = i + 1; j < fixed.length; j++) { const a = fixed[i].b, c = fixed[j].b; if (a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom && !(fixed[i].n.startsWith("DIV") && fixed[j].n.startsWith("DIV"))) overlaps.push(fixed[i].n + " x " + fixed[j].n); }
    // unreachable: visible interactive controls whose centre is covered by something else (when in viewport top 0..vh after scroll)
    const blocked = [];
    for (const el of document.querySelectorAll("a[href],button:not([disabled]),input:not([type=hidden]),select,textarea,[role=button]")) {
      const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue; const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || cs.pointerEvents === "none") continue;
      if (el.closest("[inert],[aria-hidden=true]")) continue;
      el.scrollIntoView({ block: "center" }); const bb = el.getBoundingClientRect();
      const t = document.elementFromPoint(Math.min(Math.max(bb.left + bb.width / 2, 0), vw - 1), Math.min(Math.max(bb.top + bb.height / 2, 0), innerHeight - 1));
      if (t && t !== el && !el.contains(t) && !t.contains(el)) blocked.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 30) + " covered by " + (t.getAttribute("aria-label") || t.tagName + "." + String(t.className).slice(0, 25)));
    }
    scrollTo(0, 0);
    return { vw, sw, off: off.slice(0, 6), overlaps: [...new Set(overlaps)].slice(0, 6), blocked: [...new Set(blocked)].slice(0, 8), nfixed: fixed.length };
  });
  if (shot && SHOT) await page.screenshot({ path: SHOT + "/" + shot + ".png" }).catch(() => {});
  const hs = r.sw > r.vw + 1;
  rec(!hs && !r.blocked.length && !r.overlaps.length, label, `scrollWidth=${r.sw} vw=${r.vw}${hs ? " HORIZONTAL SCROLL" : ""} offscreen=${JSON.stringify(r.off)} fixedOverlap=${JSON.stringify(r.overlaps)} coveredControls=${JSON.stringify(r.blocked)}`);
}
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const st = STATE ? JSON.parse(fs.readFileSync(STATE, "utf8")) : null;
    const ctx = await browser.newContext({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const H = process.env.D3_STORE || "http://d3a.localhost:3300";
    const go = async (u) => { await page.goto(u, { waitUntil: "load", timeout: 90000 }).catch(() => {}); };
    await go(H + "/"); await audit(page, "375 storefront home", "store-home");
    await go(H + "/products"); await audit(page, "375 storefront catalog", "store-catalog");
    const first = await page.locator('a[href^="/products/"]').first().getAttribute("href");
    await go(H + first); await audit(page, "375 storefront product page", "store-product");
    const add = page.getByRole("button", { name: /add to cart/i }).first();
    if (await add.count()) { await add.click().catch(() => {}); await page.waitForTimeout(1200); }
    await go(H + "/cart"); await audit(page, "375 storefront cart (guest, 1 item)", "store-cart");
    if (st) {
      const cookie = st.X.cookie.split("="); await ctx.addCookies([{ name: cookie[0], value: cookie.slice(1).join("="), domain: "d3a.localhost", path: "/", httpOnly: true, secure: false }]);
      await go(H + "/checkout"); await audit(page, "375 storefront checkout (signed in)", "store-checkout");
      await go(H + "/profile"); await audit(page, "375 storefront profile", "store-profile");
    }
    const octx = await browser.newContext({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const op = await octx.newPage();
    const st2 = await ownerLoginApi(octx, H); rec(st2 === 200, "owner login", String(st2));
    const og = async (u, l, s) => { await op.goto(H + u, { waitUntil: "load", timeout: 90000 }).catch(() => {}); await audit(op, l, s); };
    await og("/dashboard", "375 dashboard overview", "dash-home");
    await og("/dashboard/products", "375 dashboard products list", "dash-products");
    const pl = await op.locator('a[href^="/dashboard/products/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => /\/dashboard\/products\/[\w-]{6,}/.test(h)));
    if (pl[0]) await og(pl[0], "375 dashboard product edit", "dash-product-edit");
    await og("/dashboard/products/new", "375 dashboard product new", "dash-product-new");
    await og("/dashboard/orders", "375 dashboard orders list", "dash-orders");
    const ol = await op.locator('a[href^="/dashboard/orders/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")));
    if (ol[0]) await og(ol[0], "375 dashboard order detail", "dash-order-detail"); else rec(true, "375 dashboard order detail", "no order link");
    await browser.close();
  });
})().catch((e) => { console.error(e); process.exit(1); });

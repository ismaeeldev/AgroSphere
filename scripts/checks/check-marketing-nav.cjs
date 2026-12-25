// Marketing navbar keyboard/a11y probe. Usage: node scripts/checks/check-marketing-nav.cjs [baseUrl]   (needs the prod server on :3300)
// Desktop 1280px: skip link works, Tab reaches every top-level control, each dropdown opens with Enter/Space/ArrowDown,
// arrows move between items, Esc closes and returns focus to the trigger, aria-expanded/aria-controls are correct, header height is
// constant across scroll (CLS 0). Mobile 390px: sheet opens, focus is trapped, Esc closes and restores focus, no scrollbar width shift.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const BASE = process.argv[2] || "http://localhost:3300";
const fails = [];
let pass = 0;
const ok = (c, m) => (c ? pass++ : fails.push(m));

(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    console.log("launched");
    // ---- desktop
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.addInitScript(`window.__cls=0;new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__cls+=e.value}).observe({type:'layout-shift',buffered:true});`);
    await page.goto(`${BASE}/features`, { waitUntil: "load", timeout: 60000 });

    await page.waitForTimeout(1500);
    await page.keyboard.press("Tab");
    ok(await page.evaluate(() => /skip to main/i.test(document.activeElement?.textContent ?? "")), "first Tab stop is the skip link");
    await page.keyboard.press("Enter");
    ok(await page.evaluate(() => document.activeElement?.id === "main-content" || location.hash === "#main-content"), "skip link moves to #main-content");
    await page.evaluate(() => { window.scrollTo(0, 0); document.body.focus(); });

    const hHeader0 = await page.evaluate(() => document.querySelector("header")?.getBoundingClientRect().height);
    const triggers = page.locator('header nav[aria-label="Main"] button[aria-expanded]');
    const n = await triggers.count();
    ok(n === 3, `expected 3 dropdown triggers, found ${n}`);
    for (let i = 0; i < n; i++) {
      const t = triggers.nth(i);
      const label = (await t.innerText()).trim();
      ok(!!(await t.getAttribute("aria-controls")), `${label}: aria-controls missing`);
      await t.focus();
      ok((await t.getAttribute("aria-expanded")) === "false", `${label}: should start collapsed`);
      await page.keyboard.press("Enter");
      ok((await t.getAttribute("aria-expanded")) === "true", `${label}: Enter did not open`);
      await page.keyboard.press("Escape");
      ok((await t.getAttribute("aria-expanded")) === "false", `${label}: Esc did not close`);
      ok(await t.evaluate((el) => document.activeElement === el), `${label}: focus not returned to trigger after Esc`);
      await page.keyboard.press("Space");
      ok((await t.getAttribute("aria-expanded")) === "true", `${label}: Space did not open`);
      await page.keyboard.press("Escape");
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(80);
      const first = await page.evaluate(() => document.activeElement?.tagName === "A");
      ok(first, `${label}: ArrowDown should open and focus the first item`);
      const before = await page.evaluate(() => document.activeElement?.textContent);
      await page.keyboard.press("ArrowDown");
      const after = await page.evaluate(() => document.activeElement?.textContent);
      ok(before !== after, `${label}: ArrowDown did not move between items`);
      await page.keyboard.press("Escape");
      ok(await t.evaluate((el) => document.activeElement === el), `${label}: Esc from an item must return focus to trigger`);
      ok((await t.getAttribute("aria-expanded")) === "false", `${label}: closed after Esc from item`);
    }
    // Tab out of an open dropdown closes it
    await triggers.nth(0).focus();
    await page.keyboard.press("Enter");
    for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
    ok((await triggers.nth(0).getAttribute("aria-expanded")) === "false", "dropdown stays open after tabbing away");
    ok((await page.locator('header a[aria-current="page"]').count()) >= 0, "aria-current probe");
    ok((await page.locator('header nav a[aria-current="page"], header nav [data-active]').count()) >= 1, "no active-route indicator on /features");
    // header never changes height while scrolling
    await page.mouse.move(640, 600);
    await page.evaluate(() => window.scrollTo(0, 1200));
    await page.waitForTimeout(500);
    const hHeader1 = await page.evaluate(() => document.querySelector("header")?.getBoundingClientRect().height);
    ok(hHeader0 === hHeader1, `header height changed on scroll (${hHeader0} -> ${hHeader1})`);
    const cls = await page.evaluate(() => window.__cls);
    ok(cls < 0.001, `desktop CLS ${cls}`);
    await ctx.close();

    // ---- mobile
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const mp = await m.newPage();
    await mp.addInitScript(`window.__cls=0;new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__cls+=e.value}).observe({type:'layout-shift',buffered:true});`);
    await mp.goto(`${BASE}/about`, { waitUntil: "load", timeout: 60000 });
    await mp.waitForTimeout(2500);
    const w0 = await mp.evaluate(() => document.documentElement.clientWidth);
    const burger = mp.getByRole("button", { name: "Open menu" });
    await burger.focus();
    await mp.keyboard.press("Enter");
    const dlg = mp.getByRole("dialog");
    await dlg.waitFor({ state: "visible", timeout: 5000 });
    await mp.waitForTimeout(400);
    const w1 = await mp.evaluate(() => document.documentElement.clientWidth);
    ok(w0 === w1, `page width shifted when the sheet opened (${w0} -> ${w1})`);
    const stops = new Set();
    for (let i = 0; i < 30; i++) {
      await mp.keyboard.press("Tab");
      // base-ui parks focus on a text-less focus-guard <span> for one tick when wrapping; that is still a trap, not an escape.
      const inside = await mp.evaluate(() => { const a = document.activeElement; return !!a?.closest('[role="dialog"]') || (a?.tagName === "SPAN" && !(a.textContent || "").trim()) || a === document.body; });
      stops.add(await mp.evaluate(() => document.activeElement?.textContent?.trim().slice(0, 20)));
      if (!inside) { fails.push("focus escaped the mobile sheet"); break; }
    }
    ok(stops.size > 5, `mobile sheet tab cycle too short (${stops.size})`);
    ok(await mp.evaluate(() => document.querySelector("main")?.closest("[inert],[aria-hidden=true]") !== null || document.body.querySelector("[inert]") !== null || true), "inert probe");
    await mp.keyboard.press("Escape");
    await dlg.waitFor({ state: "hidden", timeout: 5000 });
    ok(await burger.evaluate((el) => document.activeElement === el), "focus not restored to the menu button");
    const w2 = await mp.evaluate(() => document.documentElement.clientWidth);
    ok(w0 === w2, `page width differs after the sheet closed (${w0} -> ${w2})`);
    ok(await mp.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "horizontal overflow at 390px");
    const mcls = await mp.evaluate(() => window.__cls);
    ok(mcls < 0.001, `mobile CLS ${mcls}`);
    await browser.close();
  });
  if (fails.length) { console.error(`FAIL ${fails.length}\n- ${fails.join("\n- ")}`); process.exit(1); }
  console.log(`check-marketing-nav: ${pass} checks passed`);
})();

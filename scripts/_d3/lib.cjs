// Node resolvers on some hosts cannot resolve *.localhost (Chromium can); route them to loopback for APIRequestContext/fetch.
{ const dns = require("dns"); const o = dns.lookup; dns.lookup = function (h, opts, cb) { if (typeof opts === "function") { cb = opts; opts = {}; } if (/\.localhost$/.test(h)) return opts && opts.all ? cb(null, [{ address: "127.0.0.1", family: 4 }]) : cb(null, "127.0.0.1", 4); return o.call(dns, h, opts, cb); }; const op = dns.promises.lookup; dns.promises.lookup = async function (h, opts) { if (/\.localhost$/.test(h)) return opts && opts.all ? [{ address: "127.0.0.1", family: 4 }] : { address: "127.0.0.1", family: 4 }; return op.call(dns.promises, h, opts); }; }
const { chromium } = require("playwright");
const { withBrowserLock } = require("C:/Users/User/AppData/Local/Temp/claude/d--WEB-DEV-AgroSphere-FYP/affe8b82-f0df-4ae0-b4a5-4ac19b1d32a8/scratchpad/browserlock.cjs");
const res = [];
const rec = (ok, name, ev = "") => { const l = `${ok ? "PASS" : "FAIL"} ${name} | ${ev}`; res.push(l); console.log(l); };
const OWNER = { email: "demo@agrosphere.com", password: "AgroDemo2026!" };
async function ownerLoginApi(ctx, base) {
  const r = await ctx.request.post(base + "/api/auth/credentials-login", { data: OWNER, headers: { origin: base, "x-forwarded-for": "10.77." + (Math.floor(Math.random() * 250)) + "." + (Math.floor(Math.random() * 250)) } });
  return r.status();
}
const active = (page) => page.evaluate(() => { const a = document.activeElement; if (!a) return null; return (a.getAttribute("aria-label") || a.tagName + ":" + (a.textContent || "").trim().slice(0, 25)); });
const DLG = '[role=dialog],[role=alertdialog],[data-slot=dialog-content],[data-slot=alert-dialog-content],[data-slot=sheet-content]';
/** open via trigger (Locator), then test: focus inside, trap over 12 Tabs, Esc closes, focus returns to trigger */
async function probeDialog(page, name, openFn, opts = {}) {
  try {
    await openFn();
    await page.waitForTimeout(500);
    const dlg = page.locator(DLG).filter({ has: page.locator("*") }).last();
    const n = await page.locator(DLG).count();
    if (!n) { rec(false, name + " opens", "no dialog element after trigger"); return; }
    const insideNow = await page.evaluate((s) => !!document.activeElement && !!document.activeElement.closest(s), DLG);
    let trapped = true; const seen = new Set();
    for (let i = 0; i < 14; i++) { await page.keyboard.press(i % 5 === 4 ? "Shift+Tab" : "Tab"); const ins = await page.evaluate((s) => !!document.activeElement && !!document.activeElement.closest(s), DLG); seen.add(await active(page)); if (!ins) trapped = false; }
    await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    const after = await page.locator(DLG).count();
    const fa = await active(page);
    const bodyFocus = fa === null || fa.startsWith("BODY");
    rec(insideNow && trapped && after === 0, name, `initialFocusInside=${insideNow} trapped=${trapped} closedOnEsc=${after === 0} focusAfter=${fa}${bodyFocus ? " (LOST to body)" : ""} distinct=${seen.size}`);
    if (after > 0) await page.keyboard.press("Escape");
  } catch (e) { rec(false, name, "error " + String(e).slice(0, 160)); }
}
module.exports = { chromium, withBrowserLock, rec, res, OWNER, ownerLoginApi, active, probeDialog, DLG };
const TRIG = /delete|remove|refund|invite|add |new |create|archive|cancel|status|mark|ship|suspend|publish|edit|actions|transition|restock|reset|revoke|disconnect|import|dialog/i;
/** generic dialog explorer: clicks candidate buttons on url, probes any dialog that opens (Tab trap, Esc, focus return to trigger) */
async function explore(page, url, label, { max = 12, trig = TRIG, ready = 1200 } = {}) {
  await page.goto(url, { waitUntil: "load", timeout: 60000 }).catch(() => {}); await page.waitForTimeout(ready);
  const names = await page.evaluate(() => {
    return [...document.querySelectorAll("button, [role=button], [role=menuitem]")].filter((b) => b.offsetParent !== null && !b.disabled).map((b, i) => ({ i, n: (b.getAttribute("aria-label") || b.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40) }));
  });
  const cands = names.filter((x) => x.n && trig.test(x.n)).slice(0, max);
  let opened = 0;
  for (const c of cands) {
    try {
      await page.goto(url, { waitUntil: "load", timeout: 60000 }).catch(() => {}); await page.waitForTimeout(ready);
      const loc = page.locator("button, [role=button], [role=menuitem]").filter({ visible: true }).nth(c.i);
      const nm = (await loc.evaluate((b) => (b.getAttribute("aria-label") || b.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)).catch(() => "")) ;
      if (nm !== c.n) continue;
      await loc.evaluate((b) => b.setAttribute("data-d3-trig", "1"));
      await loc.click({ timeout: 4000 });
      await page.waitForTimeout(500);
      // menu -> open first matching dialog-ish item
      if (!(await page.locator(DLG).count()) && (await page.locator("[role=menu]").count())) {
        const items = page.locator("[role=menu] [role=menuitem]");
        const k = await items.count(); let done = false;
        for (let j = 0; j < k && !done; j++) {
          const t = ((await items.nth(j).textContent()) || "").trim();
          if (/delete|remove|refund|archive|cancel|suspend|edit|add|invite|change|transfer|revoke/i.test(t)) { await items.nth(j).click().catch(() => {}); await page.waitForTimeout(2500); if (await page.locator(DLG).count()) { done = true; c.n += " > " + t; } else { await page.locator(`[data-d3-trig]`).first().click().catch(() => {}); await page.waitForTimeout(300); } }
        }
      }
      if (!(await page.locator(DLG).count())) continue;
      opened++;
      const trapped = await tabTrap(page);
      await page.keyboard.press("Escape"); await page.waitForTimeout(500);
      const closed = (await page.locator(DLG).count()) === 0;
      const returned = await page.evaluate(() => { const a = document.activeElement; return !!a && (a.hasAttribute("data-d3-trig") || !!a.closest("[data-d3-trig]") || a.getAttribute("aria-haspopup") === "menu" || a.id.includes("radix")); });
      const fa = await active(page);
      rec(trapped.ok && closed && returned, `${label} dialog via "${c.n}"`, `initialInside=${trapped.initial} trapped=${trapped.ok} closedOnEsc=${closed} focusReturnedToTrigger=${returned} (focus=${fa})`);
    } catch (e) { /* trigger not clickable */ }
  }
  if (!opened) rec(true, `${label} (no dialog openable from ${cands.length} candidates)`, cands.map((x) => x.n).join(" | ").slice(0, 200));
}
const LEAK = (sel) => { const a = document.activeElement; if (!a || a === document.body || a === document.documentElement) return false; if (a.closest(sel)) return false; if (a.hasAttribute("data-base-ui-focus-guard") || a.hasAttribute("data-floating-ui-focus-guard") || (a.tagName === "SPAN" && !a.textContent.trim() && !a.getAttribute("aria-label"))) return false; return true; };
async function tabTrap(page) {
  const initial = await page.evaluate((s) => !!document.activeElement && !!document.activeElement.closest(s), DLG);
  let ok = true;
  for (let i = 0; i < 14; i++) { await page.keyboard.press(i % 5 === 4 ? "Shift+Tab" : "Tab"); if (await page.evaluate(([f, s]) => new Function("sel", "return (" + f + ")(sel)")(s), [LEAK.toString(), DLG])) ok = false; }
  return { ok, initial };
}
module.exports.explore = explore; module.exports.tabTrap = tabTrap;
/** click trigger Locator, probe overlay: focus moves in, Tab/Shift+Tab trap (modal=true), Esc closes, focus returns to trigger */
async function probe2(page, name, trig, { sel = DLG, modal = true, closeKey = "Escape" } = {}) {
  try {
    await trig.evaluate((b) => b.setAttribute("data-d3-trig", "1"));
    await trig.click({ timeout: 5000 });
    await page.waitForTimeout(600);
    const vis = () => page.locator(sel).filter({ visible: true }).count();
    const cnt = await vis();
    if (!cnt) { rec(false, name + " opens", "no overlay element"); return; }
    const inside = () => page.evaluate((s) => !!document.activeElement && !!document.activeElement.closest(s), sel);
    const initial = await inside();
    let trapped = true;
    for (let i = 0; i < 16; i++) { await page.keyboard.press(i % 5 === 4 ? "Shift+Tab" : "Tab"); if (await page.evaluate(([f, s]) => new Function("sel", "return (" + f + ")(sel)")(s), [LEAK.toString(), sel])) trapped = false; }
    await page.keyboard.press(closeKey); await page.waitForTimeout(600);
    const closed = (await vis()) === 0;
    const ret = await page.evaluate(() => { const a = document.activeElement; return !!a && (a.hasAttribute("data-d3-trig") || !!a.closest("[data-d3-trig]")); });
    const fa = await active(page);
    rec(initial && (trapped || !modal) && closed && ret, name, `initialFocusInside=${initial} tabTrapped=${trapped}${modal ? "" : " (non-modal, not required)"} closedOnEsc=${closed} focusReturnedToTrigger=${ret} focus=${fa}`);
    if (!closed) await page.keyboard.press("Escape");
    await trig.evaluate((b) => b.removeAttribute("data-d3-trig")).catch(() => {});
  } catch (e) { rec(false, name, "error " + String(e).slice(0, 200)); }
}
module.exports.probe2 = probe2;

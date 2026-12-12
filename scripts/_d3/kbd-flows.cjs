// D3 keyboard-only flows. env: D3_STATE_FILE (customer creds json, outside repo), D3_SA_CREDS (super admin json, outside repo)
// usage: node kbd-flows.cjs <storelogin|dashlogin|salogin|checkout>
const { chromium, withBrowserLock, rec, OWNER } = require("./lib.cjs");
const fs = require("fs");
const H = "http://d3a.localhost:3300";
const stage = process.argv[2];
const st = process.env.D3_STATE_FILE ? JSON.parse(fs.readFileSync(process.env.D3_STATE_FILE, "utf8")) : null;

const sig = (page) => page.evaluate(() => { const a = document.activeElement; return a ? { tag: a.tagName, id: a.id, type: a.type || "", name: a.getAttribute("name") || "", label: a.getAttribute("aria-label") || (a.textContent || "").trim().slice(0, 30), href: a.getAttribute("href") || "", ac: a.getAttribute("autocomplete") || "" } : null; });
/** press Tab until pred(sig) true; returns tab count or -1 */
async function tabTo(page, pred, max = 150) {
  for (let i = 1; i <= max; i++) { await page.keyboard.press("Tab"); const s = await sig(page); if (s && pred(s)) return i; }
  return -1;
}
async function kbdLogin(page, url, email, password, label, okUrl) {
  await page.goto(url, { waitUntil: "networkidle", timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.waitForTimeout(3000);
  const pre = await sig(page);
  const t1 = pre && (pre.type === "email" || /email/i.test(pre.id + pre.name)) ? 0 : await tabTo(page, (s) => s.type === "email" || /email/i.test(s.id + s.name));
  if (t1 < 0) { rec(false, `${label} keyboard login: reach email`, "never focused"); return false; }
  await page.keyboard.type(email, { delay: 15 });
  const t2 = await tabTo(page, (s) => s.type === "password", 6);
  if (t2 < 0) { rec(false, `${label} keyboard login: reach password`, "not within 6 tabs"); return false; }
  await page.keyboard.type(password, { delay: 15 });
  await page.keyboard.press("Enter");
  const ok = await page.waitForURL(okUrl, { timeout: 60000 }).then(() => true, () => false);
  rec(ok, `${label} keyboard-only login`, `tabsToEmail=${t1} tabsEmailToPassword=${t2} landed=${page.url()}`);
  return ok;
}
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    if (stage === "storelogin") await kbdLogin(page, H + "/login", st.X.email, st.X.pw, "storefront", (u) => !/\/login/.test(u.pathname));
    if (stage === "dashlogin") await kbdLogin(page, H + "/dashboard/login", OWNER.email, OWNER.password, "dashboard", (u) => /^\/dashboard\/?(?!login)/.test(u.pathname) && !/login/.test(u.pathname));
    if (stage === "salogin") {
      const c = JSON.parse(fs.readFileSync(process.env.D3_SA_CREDS, "utf8"));
      const { generate } = require("otplib");
      await page.goto("http://admin.localhost:3300/super-admin/login", { waitUntil: "networkidle", timeout: 90000 }).catch(() => {});
      await page.waitForTimeout(3000);
      const pre = await sig(page);
      const t1 = pre && (pre.type === "email" || pre.id === "email") ? 0 : await tabTo(page, (s) => s.type === "email" || s.id === "email");
      await page.keyboard.type(c.email, { delay: 15 });
      const t2 = await tabTo(page, (s) => s.type === "password", 6);
      await page.keyboard.type(c.pass, { delay: 15 });
      await page.keyboard.press("Enter");
      const otp = page.getByLabel("Authenticator code");
      await otp.waitFor({ timeout: 60000 }).catch(() => {});
      let focusOnOtp = false;
      if (await otp.count()) { focusOnOtp = await page.evaluate(() => /code|otp|totp/i.test((document.activeElement.getAttribute("aria-label") || "") + document.activeElement.id + document.activeElement.name)); if (!focusOnOtp) await otp.focus(); await page.keyboard.type(await generate({ secret: c.secret }), { delay: 15 }); await page.keyboard.press("Enter"); }
      const ok = await page.waitForURL(/\/super-admin(?!\/login)/, { timeout: 60000 }).then(() => true, () => false);
      rec(ok && t1 >= 0 && t2 > 0, "super admin keyboard-only login (+TOTP)", `tabsToEmail=${t1} tabsToPassword=${t2} otpAutoFocused=${focusOnOtp} landed=${page.url()}`);
    }
    if (stage === "checkout") {
      if (!(await kbdLogin(page, H + "/login", st.X.email, st.X.pw, "storefront(checkout)", (u) => !/\/login/.test(u.pathname)))) return;
      let createSessionHit = false, assigned = null;
      await page.route("**/api/storefront/checkout/create-session", async (route) => { createSessionHit = true; await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ checkoutUrl: H + "/offline?stripe-redirect-probe=1" }) }); });
      await page.goto(H + "/products", { waitUntil: "load", timeout: 90000 }); await page.waitForTimeout(1500);
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      const a = await tabTo(page, (s) => /^\/products\/[\w-]{6,}/.test(s.href));
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/products\/[\w-]{6,}/, { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(5000);
      rec(a > 0 && /\/products\/[\w-]{6,}/.test(page.url()), "kbd checkout 1: Tab to a product card, Enter opens it", `tabs=${a} url=${page.url()}`);
      const b = await tabTo(page, (s) => /add to cart/i.test(s.label), 120);
      await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
      rec(b > 0, "kbd checkout 2: reach Add to cart by Tab and activate with Enter", `tabs=${b}`);
      await page.goto(H + "/cart", { waitUntil: "load", timeout: 90000 }); await page.waitForTimeout(1500);
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      const c = await tabTo(page, (s) => /checkout/i.test(s.label + s.href), 120);
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/checkout/, { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(6000);
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      rec(c > 0 && /\/checkout/.test(page.url()), "kbd checkout 3: reach Checkout from /cart by Tab+Enter", `tabs=${c} url=${page.url()}`);
      const ids = await page.evaluate(() => [...document.querySelectorAll('[id^="ship-"]')].map((e) => ({ id: e.id, tag: e.tagName, type: e.type || "", value: e.value })));
      const vals = { fullName: "Keyboard Tester", phone: "+254700000009", line1: "1 Key Street", line2: "", city: "Nairobi", region: "Nairobi", postalCode: "00100", country: "Kenya", taxId: "" };
      let filled = 0;
      for (const f of ids) {
        const name = f.id.replace("ship-", "");
        if (f.value && f.tag === "SELECT") continue;
        const t = await tabTo(page, (s) => s.id === f.id, 80);
        if (t < 0) { rec(false, `kbd checkout 4: field ${f.id} reachable by Tab`, "not reached"); continue; }
        if (f.tag === "SELECT") { await page.keyboard.type((vals[name] || "K").slice(0, 1)); filled++; continue; }
        if (vals[name]) { await page.keyboard.type(vals[name], { delay: 8 }); filled++; }
      }
      rec(filled > 0, "kbd checkout 4: fill shipping form by keyboard only", `fields=${ids.map((x) => x.id).join(",")} filled=${filled}`);
      const p = await tabTo(page, (s) => /pay now/i.test(s.label), 80);
      const disabled = await page.evaluate(() => { const a = document.activeElement; return !!a && a.disabled; });
      rec(p > 0, "kbd checkout 5: Pay Now reachable by Tab", `tabs=${p} disabledAttr=${disabled} focus=${JSON.stringify(await sig(page))}`);
      if (p > 0) {
        await page.keyboard.press("Enter");
        await page.waitForURL(/stripe-redirect-probe/, { timeout: 30000 }).catch(() => {});
        rec(createSessionHit && /stripe-redirect-probe/.test(page.url()), "kbd checkout 6: Enter on Pay Now calls create-session and navigates to checkoutUrl (Stripe redirect simulated by route fulfil)", `createSessionHit=${createSessionHit} url=${page.url()}`);
      }
    }
    await browser.close();
  });
})().catch((e) => { console.error(e); process.exit(1); });

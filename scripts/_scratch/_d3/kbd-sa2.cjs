// SA tenant detail dialogs on the throwaway tenant (opened by keyboard, Esc only, never confirmed)
const { chromium, withBrowserLock, rec, DLG, tabTrap } = require("./lib.cjs");
const fs = require("fs"); const { generate } = require("otplib");
const c = JSON.parse(fs.readFileSync(process.env.D3_SA_CREDS, "utf8")); const B = "http://admin.localhost:3300";
(async () => { await withBrowserLock(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage();
  await page.goto(B + "/super-admin/login", { waitUntil: "networkidle", timeout: 90000 }); await page.waitForTimeout(3000);
  await page.fill("#email", c.email); await page.fill("#password", c.pass); await page.click("button[type=submit]");
  const otp = page.getByLabel("Authenticator code"); await otp.waitFor({ timeout: 60000 }).catch(() => {});
  if (await otp.count()) await page.keyboard.type(await generate({ secret: c.secret }));
  await page.waitForURL(/\/super-admin(?!\/login)/, { timeout: 60000, waitUntil: "commit" });
  for (const name of (process.env.D3_ONLY?[/Permanently Delete/]:[/Impersonate/, /Reset owner two-step/, /Suspend/, /Permanently Delete/])) {
    await page.goto(B + "/super-admin/tenants/" + process.env.D3_TID, { waitUntil: "load", timeout: 90000 }); await page.waitForTimeout(5000);
    const t = page.getByRole("button", { name }).first();
    if (!(await t.count())) { rec(false, "SA " + name, "button not found"); continue; }
    await t.evaluate((b) => b.setAttribute("data-d3-trig", "1")); await t.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(1000);
    if (!(await page.locator(DLG).count())) { rec(false, "SA dialog " + name, "no dialog opened by Enter"); continue; }
    if (process.env.D3_SEQ) { console.log(await page.evaluate(() => [...document.querySelectorAll("[role=alertdialog] button,[role=alertdialog] input,[role=alertdialog] span[tabindex]")].map((e) => e.outerHTML.slice(0, 260)).join(" ## ")));
const q=[]; for (let i=0;i<10;i++){ await page.keyboard.press("Tab"); q.push(await page.evaluate(()=>{const a=document.activeElement;return a.tagName+":"+(a.getAttribute("aria-label")||a.textContent||"").trim().slice(0,16)+(a.closest("[role=alertdialog],[role=dialog]")?"[in]":"[OUT]")+(a.hasAttribute("data-base-ui-focus-guard")?"G":"")})); } console.log(q.join(" | ")); }
    const tr = await tabTrap(page); await page.keyboard.press("Escape"); await page.waitForTimeout(700);
    const closed = (await page.locator(DLG).count()) === 0;
    const ret = await page.evaluate(() => { const a = document.activeElement; return !!a && (a.hasAttribute("data-d3-trig") || !!a.closest("[data-d3-trig]")); });
    rec(tr.initial && tr.ok && closed && ret, "SA dialog " + name, `initialInside=${tr.initial} trapped=${tr.ok} closedOnEsc=${closed} focusReturned=${ret}`);
  }
  await browser.close(); }); })().catch((e) => { console.error(e); process.exit(1); });

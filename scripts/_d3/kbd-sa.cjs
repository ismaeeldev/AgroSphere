const { chromium, withBrowserLock, rec, explore, probe2 } = require("./lib.cjs");
const fs = require("fs"); const { generate } = require("otplib");
const c = JSON.parse(fs.readFileSync(process.env.D3_SA_CREDS, "utf8"));
const B = "http://admin.localhost:3300";
async function login(page) {
  await page.goto(B + "/super-admin/login", { waitUntil: "networkidle", timeout: 90000 });
  await page.fill("#email", c.email); await page.fill("#password", c.pass); await page.click("button[type=submit]");
  const otp = page.getByLabel("Authenticator code"); await otp.waitFor({ timeout: 60000 }).catch(() => {});
  if (await otp.count()) await page.keyboard.type(await generate({ secret: c.secret }));
  await page.waitForURL(/\/super-admin(?!\/login)/, { timeout: 60000, waitUntil: "commit" });
}
(async () => { await withBrowserLock(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage();
  await login(page); rec(true, "super admin login (pointer)", page.url());
  if (process.env.D3_SA_STORE) { fs.writeFileSync(process.env.D3_SA_STORE, JSON.stringify(await ctx.cookies())); }
  await page.waitForTimeout(2000);
  const sb = page.getByRole("button", { name: /^Search/ }); if (await sb.count()) await probe2(page, "super-admin command palette", sb.first());
  const paths = (process.env.D3_SA_PAGES || "tenants,settings,settings/staff,billing,moderation,support,observability,audit,system").split(",");
  for (const p of paths) { const pg = await ctx.newPage(); await explore(pg, `${B}/super-admin/${p}`, `super-admin/${p}`, { max: 8 }); await pg.close(); }
  const tp = await ctx.newPage(); await tp.goto(B + "/super-admin/tenants", { waitUntil: "load", timeout: 60000 }); await tp.waitForTimeout(2000);
  const tl = await tp.locator('a[href^="/super-admin/tenants/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => h && /\/tenants\/[a-z0-9]{10,}$/.test(h)));
  const mine = tl[0]; await tp.close();
  if (mine) { const pg = await ctx.newPage(); await explore(pg, B + mine, "super-admin/tenants/[id] (first listed tenant, dialogs only opened+Esc, never confirmed)", { max: 10, trig: /suspend|delete|restore|impersonat|reactivate|reset|transfer|approve|reject|change plan|extend/i }); await pg.close(); }
  await browser.close(); }); })().catch((e) => { console.error(e); process.exit(1); });

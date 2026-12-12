const { chromium, withBrowserLock } = require("./lib.cjs");
const fs = require("fs"); const { generate } = require("otplib"); const c = JSON.parse(fs.readFileSync(process.env.D3_SA_CREDS, "utf8")); const B = "http://admin.localhost:3300";
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext(); const page = await ctx.newPage();
  await page.goto(B + "/super-admin/login", { waitUntil: "networkidle", timeout: 90000 }); await page.waitForTimeout(3000);
  await page.fill("#email", c.email); await page.fill("#password", c.pass); await page.click("button[type=submit]");
  const otp = page.getByLabel("Authenticator code"); await otp.waitFor({ timeout: 60000 }).catch(() => {}); if (await otp.count()) await page.keyboard.type(await generate({ secret: c.secret }));
  await page.waitForURL(/\/super-admin(?!\/login)/, { timeout: 60000, waitUntil: "commit" }); await page.waitForTimeout(2000);
  fs.writeFileSync(process.argv[2], (await ctx.cookies()).map((k) => k.name + "=" + k.value).join("; ")); console.log("ok"); await b.close(); }); })();

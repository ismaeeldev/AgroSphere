// DEV-ONLY Audit D: diagnose step-up "incorrect code".
import { chromium } from "playwright";
import { BASE, login, log, freshCode, withBrowserLock } from "../superadmin/superadmin-d-live-lib.mts";
await withBrowserLock(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext(); const page = await ctx.newPage(); page.setDefaultTimeout(90000);
  await login(page);
  for (let i = 0; i < 3; i++) {
    const c = await freshCode(); const t = Date.now();
    const r = await page.request.post(`${BASE}/api/platform/mfa/step-up`, { data: { token: c }, headers: { origin: BASE } });
    log({ i, step: Math.floor(t / 30000), status: r.status(), body: (await r.text()).slice(0, 120), ms: Date.now() - t });
  }
  await b.close();
});
process.exit(0);

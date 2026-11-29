/* eslint-disable @typescript-eslint/no-explicit-any */
// DEV-ONLY: fee notice SSR + CLS check on the demo tenant (read only; sets only the UI dismissal cookie in a throwaway browser context).
import { chromium } from "playwright";
const base = "http://demo.localhost:3000";
const auth = "../docs/screenshots/dashboard/.auth.json";
const browser = await chromium.launch();
try {
  for (const dismissed of [false, true]) {
    for (const path of ["/dashboard/billing", "/dashboard/finance"]) {
      const ctx = await browser.newContext({ storageState: auth });
      if (dismissed) await ctx.addCookies([{ name: "fee-notice-dismissed-v1", value: "1", domain: "demo.localhost", path: "/" }]);
      const res = await ctx.request.get(base + path, { timeout: 240000 });
      const html = await res.text();
      const page = await ctx.newPage();
      await page.addInitScript(() => { (window as any).__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) (window as any).__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); });
      await page.goto(base + path, { waitUntil: "load", timeout: 240000 });
      await page.waitForTimeout(4000);
      const visible = await page.getByRole("region", { name: "Payment fees have changed" }).count();
      const cls = await page.evaluate(() => (window as any).__cls);
      console.log(path, "cookie:", dismissed, "| SSR html has notice:", html.includes("Payment fees have changed"), "| in DOM:", visible, "| CLS:", cls.toFixed(4));
      if (!dismissed && path === "/dashboard/billing") {
        await page.getByRole("button", { name: "Got it" }).click();
        console.log("  after click cookie set:", (await ctx.cookies()).some((c) => c.name === "fee-notice-dismissed-v1"), "visible:", await page.getByRole("region", { name: "Payment fees have changed" }).count());
        await page.reload({ waitUntil: "load" });
        console.log("  after reload visible:", await page.getByRole("region", { name: "Payment fees have changed" }).count());
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); }

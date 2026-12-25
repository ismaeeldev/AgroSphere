// DEV-ONLY Audit D: suspend/reactivate via real UI + measure storefront/API effect latency (SD-140/SD-322).
import { chromium } from "playwright";
import { BASE, login, log, stepUpIfPrompted, withBrowserLock } from "../superadmin/superadmin-d-live-lib.mts";
const tenant = process.env.SA_TENANT_ID!; const SF = "http://auditd2.localhost:3300";
const code = async (u: string) => { try { return (await fetch(SF + u, { redirect: "manual", signal: AbortSignal.timeout(30000) })).status; } catch { return -1; } };
async function until(want: (s: number) => boolean, t0: number) { for (let i = 0; i < 60; i++) { const s = await code("/"); if (want(s)) return { ms: Date.now() - t0, s }; await new Promise((r) => setTimeout(r, 500)); } return { ms: -1, s: await code("/") }; }
await withBrowserLock(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext()).newPage(); page.setDefaultTimeout(90000);
  page.on("response", (r) => { const u = r.url(); if (/\/api\//.test(u) && r.request().method() !== "GET") r.text().then((t) => log({ net: r.request().method(), url: u.replace(BASE, ""), status: r.status(), body: t.slice(0, 160) })).catch(() => {}); });
  await login(page);
  log({ before: await code("/"), apiBefore: await code("/api/products") });
  await page.goto(`${BASE}/super-admin/tenants/${tenant}`, { waitUntil: "load" }); await page.waitForLoadState("networkidle").catch(() => {});
  await page.getByRole("button", { name: /suspend merchant access/i }).first().click();
  await page.getByRole("dialog").getByRole("combobox").click();
  await page.getByRole("option", { name: /policy/i }).click();
  await page.locator("#suspend-confirm").fill("SUSPEND");
  await page.getByRole("dialog").getByRole("button", { name: /confirm suspension/i }).click();
  await stepUpIfPrompted(page);
  const t0 = Date.now();
  log({ suspendLatencyToStorefront503: await until((s) => s === 503, t0) });
  log({ suspendedStorefrontPaths: { home: await code("/"), products: await code("/products"), dashLogin: await code("/dashboard/login"), api: await code("/api/cart") } });
  await page.screenshot({ path: "../docs/audit-evidence/D/suspended-admin.png" });
  await page.getByRole("button", { name: /reactivate merchant store/i }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: /confirm reactivation/i }).click();
  await stepUpIfPrompted(page);
  const t1 = Date.now();
  log({ reactivateLatencyToStorefront200: await until((s) => s === 200, t1) });
  await b.close();
});
process.exit(0);

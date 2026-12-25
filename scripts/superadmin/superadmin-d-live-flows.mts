// DEV-ONLY critical-flow checks.
// usage: SA_CREDS=<path> SA_TENANT_ID=<THROWAWAY tenant id> npx tsx scripts/superadmin/superadmin-d-live-flows.mts [flow ...]
// flows: login suspend plan impersonate announcement audit. NEVER point SA_TENANT_ID at the demo tenant. Stripe TEST only.
// NOT run yet: selectors are written from reading the components and must be confirmed against the live DOM in the first live round.
import { chromium, type Page } from "playwright";
import { BASE, login, log, stepUpIfPrompted, withBrowserLock } from "./superadmin-d-live-lib.mts";

const tenant = process.env.SA_TENANT_ID;
const only = process.argv.slice(2);
const want = (n: string) => only.length === 0 || only.includes(n);
const step = async (name: string, fn: () => Promise<void>) => {
  try { await fn(); log({ step: name, ok: true }); } catch (e) { log({ step: name, ok: false, error: String(e).replace(/001b[[0-9;]*m/g, "").slice(0, 900) }); process.exitCode = 1; }
};
const toast = async (p: Page, re: RegExp) => {
  const t = p.locator("[data-sonner-toast]").filter({ hasText: re }).first();
  await t.waitFor({ timeout: 180000 });
  const text = (await t.innerText()).replace(/\s+/g, " ");
  log({ toast: text });
  if (/could not|failed|error|cannot|not allowed|forbidden/i.test(text)) throw new Error("error toast: " + text);
};

await withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
    page.setDefaultTimeout(300000);
    if (want("login")) await step("login+mfa", async () => { await login(page); await page.getByRole("navigation").first().waitFor(); });
    else await login(page);

    const hydrate = async () => { await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {}); };
    const openTenant = async () => { await page.goto(`${BASE}/super-admin/tenants/${tenant}`, { waitUntil: "load" }); await hydrate(); };

    if (want("suspend") && tenant) await step("suspend (policy_violation) then reactivate, with focus return on Esc", async () => {
      await openTenant();
      const alreadySuspended = await page.getByRole("button", { name: /reactivate merchant store/i }).first().isVisible().catch(() => false);
      log({ alreadySuspended });
      const trigger = page.getByRole("button", { name: /suspend merchant access/i }).first();
      if (!alreadySuspended) {
      await trigger.click();
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      log({ suspendEscFocusReturnedToTrigger: await trigger.evaluate((el) => el === document.activeElement) });
      await trigger.click();
      await page.getByRole("dialog").getByRole("combobox").click();
      await page.getByRole("option", { name: /policy/i }).click();
      await page.locator("#suspend-confirm").fill("SUSPEND");
      await page.getByRole("dialog").getByRole("button", { name: /confirm suspension/i }).click();
      await stepUpIfPrompted(page);
      await toast(page, /suspended/i);
      await hydrate();
      }
      await page.getByRole("button", { name: /reactivate merchant store/i }).first().click();
      await page.getByRole("alertdialog").getByRole("button", { name: /confirm reactivation/i }).click();
      await stepUpIfPrompted(page);
      await toast(page, /reactivated/i);
    });

    if (want("plan") && tenant) await step("edit details (plan) opens, Esc/Cancel keeps focus sane", async () => {
      await openTenant();
      const edit = page.getByRole("button", { name: "Edit Details" }).first();
      await edit.click();
      await page.getByRole("button", { name: /cancel/i }).first().click();
      await edit.waitFor();
      log({ editButtonVisibleAfterCancel: await edit.isVisible() });
    });

    if (want("planchange") && tenant) await step("plan change (business -> standard) saves, focus sane", async () => {
      await openTenant();
      const edit = page.getByRole("button", { name: "Edit Details" }).first();
      await edit.click();
      await page.locator("#plan").click();
      await page.getByRole("listbox").getByRole("option", { name: "Standard" }).click();
      await page.getByRole("button", { name: /^(save|update)/i }).first().click();
      await stepUpIfPrompted(page);
      await toast(page, /updated|saved/i);
      await hydrate();
      log({ editButtonVisibleAfterSave: await page.getByRole("button", { name: "Edit Details" }).first().isVisible() });
    });

    if (want("banner") && tenant) await step("impersonation banner on every dashboard page type, then End Session", async () => {
      await openTenant();
      await page.getByRole("button", { name: /impersonate store session/i }).first().click();
      await page.getByRole("dialog").getByRole("textbox").first().fill("Automated verification of the read-only banner on all page types");
      await page.route("**/impersonate", async (route) => {
        const res = await route.fetch({ url: route.request().url().replace("admin.localhost", "127.0.0.1"), headers: { ...route.request().headers(), host: "admin.localhost:3300" } });
        if (res.status() !== 200) return route.fulfill({ response: res });
        const j = (await res.json().catch(() => ({}))) as { redirectTo?: string };
        return route.fulfill({ response: res, json: { ...j, redirectTo: (j.redirectTo ?? "").replace(/^https:/, "http:") } });
      });
      await page.getByRole("dialog").getByRole("button", { name: /open tenant dashboard/i }).click();
      await stepUpIfPrompted(page);
      await page.waitForURL(/\/dashboard/, { timeout: 120000 });
      const origin = new URL(page.url()).origin;
      const paths = ["/dashboard", "/dashboard/products", "/dashboard/orders", "/dashboard/customers", "/dashboard/analytics", "/dashboard/finance", "/dashboard/settings", "/dashboard/ai/diagnosis", "/dashboard/invoices"];
      for (const path of paths) {
        for (const w of [1280, 390]) {
          await page.setViewportSize({ width: w, height: 900 });
          const r = await page.goto(origin + path, { waitUntil: "load", timeout: 120000 }).catch(() => null);
          await page.waitForTimeout(1200);
          const banner = page.getByText(/viewing as .* \(read-only\)/i).first();
          const o = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > innerWidth + 1, bannerH: document.getElementById("imp-banner-spacer")?.getBoundingClientRect().height ?? 0 }));
          const b = await banner.boundingBox().catch(() => null);
          log({ path, w, status: r?.status() ?? 0, bannerVisible: !!b, bannerTop: b ? Math.round(b.y) : null, overflow: o.overflow, spacer: Math.round(o.bannerH) });
        }
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(origin + "/dashboard", { waitUntil: "load" });
      await page.getByRole("button", { name: "End Session" }).click();
      await page.waitForURL((u) => !/\/dashboard/.test(u.pathname) || /login/.test(u.pathname), { timeout: 60000 }).catch(() => {});
      log({ afterEndUrl: new URL(page.url()).pathname });
    });

    if (want("impersonate") && tenant) await step("impersonate then End Session", async () => {
      await openTenant();
      await page.getByRole("button", { name: /impersonate store session/i }).first().click();
      await page.getByRole("dialog").getByRole("textbox").first().fill("Automated verification of read-only dashboard access");
      // The API returns an https redirectTo; this local prod server has no TLS, so capture it and follow the http equivalent.
      let redirectTo = "";
      await page.route("**/impersonate", async (route) => {
        const res = await route.fetch({ url: route.request().url().replace("admin.localhost", "127.0.0.1"), headers: { ...route.request().headers(), host: "admin.localhost:3300" } });
        if (res.status() !== 200) return route.fulfill({ response: res });
        const j = (await res.json().catch(() => ({}))) as { redirectTo?: string };
        redirectTo = j.redirectTo ?? "";
        return route.fulfill({ response: res, json: { ...j, redirectTo: redirectTo.replace(/^https:/, "http:") } });
      });
      await page.getByRole("dialog").getByRole("button", { name: /open tenant dashboard/i }).click();
      await stepUpIfPrompted(page);
      for (let i = 0; i < 120 && !redirectTo; i++) await page.waitForTimeout(1000);
      log({ redirectScheme: redirectTo.split(":")[0] });
      await page.waitForURL(/\/dashboard/, { timeout: 90000 });
      await page.getByRole("button", { name: "End Session" }).click();
      await page.waitForURL((u) => !/\/dashboard/.test(u.pathname) || /login/.test(u.pathname), { timeout: 60000 }).catch(() => {});
      log({ afterEndUrl: new URL(page.url()).pathname });
    });

    if (want("announcement")) await step("announcement create (scheduled 2031, invisible) then end", async () => {
      await page.goto(`${BASE}/super-admin/settings/announcements`);
      await page.getByRole("button", { name: "New announcement" }).click();
      await page.fill("#an-title", "ZZ-D live test");
      await page.fill("#an-body", "Automated verification notice; scheduled far in the future and ended immediately.");
      await page.fill("#an-start", "2031-01-01T00:00");
      await page.fill("#an-end", "2031-01-02T00:00");
      await page.getByRole("button", { name: /^(save|create|publish)/i }).last().click();
      await stepUpIfPrompted(page);
      await toast(page, /saved|created|published|announcement/i);
      await page.getByRole("button", { name: "End now ZZ-D live test" }).click();
      await stepUpIfPrompted(page);
      await toast(page, /ended|updated|saved/i);
    });

    if (want("legal")) await step("legal-acceptance export (step-up button)", async () => {
      await page.goto(`${BASE}/super-admin/settings/legal-acceptance`, { waitUntil: "load" });
      await hydrate();
      const dl = page.waitForEvent("download", { timeout: 120000 }).catch(() => null);
      await page.getByRole("button", { name: /export csv/i }).click();
      await stepUpIfPrompted(page);
      log({ legalExportDownloaded: !!(await dl) });
    });

    if (want("audit")) await step("audit export", async () => {
      await page.goto(`${BASE}/super-admin/audit`);
      await page.getByRole("heading", { name: /audit/i }).first().waitFor();
      await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {}); // hydrate before clicking
      const dl = page.waitForEvent("download", { timeout: 120000 }).catch(() => null);
      await page.getByRole("button", { name: /export/i }).first().click();
      await stepUpIfPrompted(page);
      log({ exportDownloaded: !!(await dl) });
    });
  } finally {
    await browser.close();
  }
});

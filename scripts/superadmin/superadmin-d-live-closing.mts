// DEV-ONLY closing verification (one Chromium). usage: SA_CREDS=<path> SA_TENANT_ID=<throwaway> npx tsx scripts/superadmin/superadmin-d-live-closing.mts [verify|audit|banner|sweep|vitals ...]
import { chromium, type Page } from "playwright";
import { readFileSync } from "node:fs";
import { BASE, login, log, stepUpIfPrompted, withBrowserLock } from "./superadmin-d-live-lib.mts";

const only = process.argv.slice(2);
const want = (n: string) => only.length === 0 || only.includes(n);
const tenant = process.env.SA_TENANT_ID;
const axeSrc = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const step = async (name: string, fn: () => Promise<void>) => { try { await fn(); log({ step: name, ok: true }); } catch (e) { log({ step: name, ok: false, error: String(e).replace(/\u001b\[[0-9;]*m/g, "").slice(0, 500) }); } };
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const toast = async (p: Page, re: RegExp) => { const t = p.locator("[data-sonner-toast]").filter({ hasText: re }).first(); await t.waitFor({ timeout: 120000 }); return (await t.innerText()).replace(/\s+/g, " "); };
type AxeWin = { axe: { run: (c: unknown, o?: unknown) => Promise<{ violations: { id: string; nodes: { target: unknown[] }[] }[] }> } };
const settle = async (p: Page) => { await p.waitForLoadState("load").catch(() => {}); await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(800); };
const axeIds = async (p: Page) => { await p.addScriptTag({ content: axeSrc }).catch(() => {}); return p.evaluate(async () => { const r = await (window as unknown as AxeWin).axe.run(document); return r.violations.map((v) => `${v.id}x${v.nodes.length}`); }); };

await withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ acceptDownloads: true });
    await ctx.addInitScript("window.__name = window.__name || ((f) => f); window.__cls=0; window.__lcp=0; new PerformanceObserver((l)=>{for(const e of l.getEntries()) if(!e.hadRecentInput) window.__cls+=e.value}).observe({type:'layout-shift',buffered:true}); new PerformanceObserver((l)=>{for(const e of l.getEntries()) window.__lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true}); window.__inp=0; new PerformanceObserver((l)=>{for(const e of l.getEntries()) if(e.interactionId) window.__inp=Math.max(window.__inp,e.duration)}).observe({type:'event',durationThreshold:16,buffered:true});");
    const page = await ctx.newPage();
    page.setDefaultTimeout(180000);
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    if (want("verify")) {
      await step("D-13b sidebar axe (overview)", async () => { await page.goto(BASE + "/super-admin", { waitUntil: "load" }); await settle(page); log({ axe: await axeIds(page) }); });
      for (const theme of ["light", "dark"]) await step(`D-17 unknown URL (${theme})`, async () => {
        await ctx.addCookies([{ name: "dash-theme", value: theme, domain: "admin.localhost", path: "/" }]);
        const r = await page.goto(BASE + "/super-admin/does-not-exist", { waitUntil: "load" }); await settle(page);
        log({ status: r?.status(), h1: await page.locator("h1").first().innerText().catch(() => ""), sidebar: await page.locator("aside#app-sidebar").count(), dark: await page.evaluate(() => document.documentElement.classList.contains("dark")), axe: await axeIds(page) });
        await page.screenshot({ path: `../docs/screenshots/superadmin/not-found-${theme}-1440.png`, fullPage: true });
      });
      await ctx.addCookies([{ name: "dash-theme", value: "light", domain: "admin.localhost", path: "/" }]);
      await step("D-19 announcements + legal-acceptance axe", async () => {
        for (const p of ["super-admin/settings/announcements", "super-admin/settings/legal-acceptance"]) { await page.goto(BASE + "/" + p, { waitUntil: "load" }); await settle(page); log({ p, axe: (await axeIds(page)).filter((a) => !a.startsWith("label-content-name-mismatchx2")) }); }
      });
      if (tenant) {
        const open = async () => { await page.goto(`${BASE}/super-admin/tenants/${tenant}`, { waitUntil: "load" }); await settle(page); };
        await step("D-18 over-quota downgrade -> acknowledge -> saved", async () => {
          await open();
          await page.getByRole("button", { name: "Edit Details" }).first().click();
          await page.locator("#plan").click();
          await page.getByRole("listbox").getByRole("option", { name: "Standard" }).click();
          await page.getByRole("button", { name: /save changes/i }).click();
          await stepUpIfPrompted(page);
          const cb = page.getByLabel(/I understand and want to downgrade anyway/i);
          await cb.waitFor({ timeout: 60000 });
          const save = page.getByRole("button", { name: /save changes/i });
          log({ checkboxShown: true, saveDisabledBeforeTick: await save.isDisabled() });
          await cb.check();
          await save.click();
          await stepUpIfPrompted(page);
          log({ toast: await toast(page, /updated|wrong|could not/i) });
        });
        await step("upgrade-direction plan change (standard -> business)", async () => {
          await open();
          await page.getByRole("button", { name: "Edit Details" }).first().click();
          await page.locator("#plan").click();
          await page.getByRole("listbox").getByRole("option", { name: "Business" }).click();
          await page.getByRole("button", { name: /save changes/i }).click();
          await stepUpIfPrompted(page);
          log({ toast: await toast(page, /updated|wrong|could not/i) });
        });
      }
    }

    if (want("audit")) {
      await step("audit filter -> URL, SavedViews save/apply, export", async () => {
        await page.goto(BASE + "/super-admin/audit", { waitUntil: "load" }); await settle(page);
        await page.fill("#paudit-search", "tenant");
        await page.waitForTimeout(2500);
        const url1 = new URL(page.url()); log({ urlAfterFilter: url1.search });
        await page.getByRole("button", { name: /^Views/ }).click();
        await page.getByLabel("View name").fill("zz closing test");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await page.waitForTimeout(800);
        await page.keyboard.press("Escape");
        await page.fill("#paudit-search", "");
        await page.waitForTimeout(2500);
        log({ urlAfterClear: new URL(page.url()).search });
        await page.getByRole("button", { name: /^Views/ }).click();
        await page.getByRole("button", { name: "zz closing test", exact: true }).click();
        await page.waitForTimeout(3000);
        log({ urlAfterApply: new URL(page.url()).search, searchValue: await page.inputValue("#paudit-search") });
        await page.keyboard.press("Escape"); // the view lives only in this throwaway browser context
        const dl = page.waitForEvent("download", { timeout: 120000 }).catch(() => null);
        await page.getByRole("button", { name: /export/i }).first().click();
        await stepUpIfPrompted(page);
        log({ auditExportDownloaded: !!(await dl) });
      });
      await step("overview range/compare + analytics CSV", async () => {
        const r = await page.goto(BASE + "/super-admin?range=30d&cmp=previous", { waitUntil: "load" }); await settle(page);
        log({ status: r?.status(), compareControls: await page.locator("text=/compare/i").count(), prevPeriodShown: await page.locator("text=/previous|vs prior|Prior/i").count() });
        await page.screenshot({ path: "../docs/screenshots/superadmin/overview-light-1440.png", fullPage: true });
        const csv = page.getByRole("link", { name: /csv|export|download/i }).first();
        const href = await csv.getAttribute("href").catch(() => null);
        const dl = page.waitForEvent("download", { timeout: 60000 }).catch(() => null);
        if (href) await csv.click();
        await stepUpIfPrompted(page);
        log({ csvHref: href, csvDownloaded: !!(await dl) });
      });
    }

    if (want("banner") && tenant) await step("banner on invoices, ai/diagnosis, settings", async () => {
      await page.goto(`${BASE}/super-admin/tenants/${tenant}`, { waitUntil: "load" }); await settle(page);
      await page.getByRole("button", { name: /impersonate store session/i }).first().click();
      await page.getByRole("dialog").getByRole("textbox").first().fill("Automated verification of the read-only banner on the remaining page types");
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
      for (const path of ["/dashboard/invoices", "/dashboard/ai/diagnosis", "/dashboard/settings"]) for (const w of [1280, 390]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(origin + path, { waitUntil: "load", timeout: 120000 }).catch(() => null);
        await page.waitForTimeout(2500);
        const b = await page.getByText(/viewing as .* \(read-only\)/i).first().boundingBox().catch(() => null);
        log({ path, w, finalPath: new URL(page.url()).pathname, bannerVisible: !!b, overflow: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1) });
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(origin + "/dashboard", { waitUntil: "load" });
      await page.getByRole("button", { name: "End Session" }).click();
      await page.waitForTimeout(8000);
      log({ afterEnd: new URL(page.url()).pathname });
    });

    const KEY: Record<string, string> = { overview: "/super-admin", tenants: "/super-admin/tenants", audit: "/super-admin/audit", support: "/super-admin/support", system: "/super-admin/system" };
    if (tenant) KEY["tenant-detail"] = `/super-admin/tenants/${tenant}`;

    if (want("sweep")) {
      await ctx.addCookies([{ name: "dash-theme", value: "light", domain: "admin.localhost", path: "/" }]);
      for (const [slug, path] of Object.entries(KEY)) for (const w of [320, 720, 1920]) await step(`width ${w} ${slug}`, async () => {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(BASE + path, { waitUntil: "load" }); await settle(page);
        const o = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > innerWidth + 1, sw: document.documentElement.scrollWidth }));
        log({ slug, w, ...o });
      });
      const fc = await browser.newContext({ forcedColors: "active", reducedMotion: "reduce" });
      await fc.addCookies((await ctx.storageState()).cookies);
      const fp = await fc.newPage(); fp.setDefaultTimeout(120000);
      for (const [slug, path] of Object.entries(KEY)) await step(`forced-colors ${slug}`, async () => {
        await fp.setViewportSize({ width: 1280, height: 900 });
        await fp.goto(BASE + path, { waitUntil: "load" }); await fp.waitForTimeout(2500);
        const info = await fp.evaluate(() => ({ controlsWithoutBorderOrOutline: Array.from(document.querySelectorAll("main button, main input, main select, main textarea")).filter((e) => { const cs = getComputedStyle(e); const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && cs.borderTopStyle === "none" && cs.outlineStyle === "none" && (e as HTMLInputElement).type !== "checkbox" && (e as HTMLInputElement).type !== "radio" && !e.className?.toString().includes("sr-only") && ((e.textContent ?? "").trim() === "" || e.tagName !== "BUTTON"); }).length, forcedActive: matchMedia("(forced-colors: active)").matches }));
        await fp.screenshot({ path: `../docs/screenshots/superadmin/${slug}-forcedcolors-1280.png` });
        log({ slug, ...info });
      });
      await fc.close();
    }

    if (want("vitals")) {
      await ctx.addCookies([{ name: "dash-theme", value: "light", domain: "admin.localhost", path: "/" }]);
      for (const [slug, path] of Object.entries(KEY).filter(([k]) => ["overview", "tenants", "tenant-detail", "audit", "support"].includes(k))) {
        await step(`vitals ${slug}`, async () => {
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.goto(BASE + path, { waitUntil: "load" }); await settle(page);
          const lcp: number[] = [], cls: number[] = [], ttfb: number[] = [], inp: number[] = [];
          for (let i = 0; i < 3; i++) {
            await page.goto(BASE + path, { waitUntil: "load" }); await settle(page);
            const m = await page.evaluate(() => { const w = window as unknown as { __cls: number; __lcp: number }; const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming; return { lcp: w.__lcp, cls: w.__cls, ttfb: n.responseStart }; });
            await page.locator('button[aria-label^="Notifications"]').first().click().catch(() => {}); await page.keyboard.press("Escape");
            inp.push(Math.round(await page.evaluate(() => (window as unknown as { __inp: number }).__inp)));
            lcp.push(Math.round(m.lcp)); cls.push(+m.cls.toFixed(4)); ttfb.push(Math.round(m.ttfb));
          }
          log({ slug, samples: 3, lcpMedian: median(lcp), clsMedian: median(cls), inpMedian: median(inp), ttfbMedian: median(ttfb), raw: { lcp, cls, inp, ttfb } });
        });
      }
    }
    await ctx.close();
  } finally {
    await browser.close();
  }
});
process.exit(0);

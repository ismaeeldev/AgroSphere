// DEV-ONLY: full page x theme x width matrix with defect probes (resumable: existing screenshots are skipped, probes still logged only for new shots).
// usage: SA_CREDS=<path> npx tsx scripts/superadmin/superadmin-d-live-matrix.mts [--theme=light|dark] [--widths=1440,390] [--force] [slug ...]
// Per shot: overflow offenders (elements wider than the viewport, outside overflow containers), axe color-contrast targets,
// touch targets < 44px (<= 768 only), screenshot. One Chromium (browserlock). Output: docs/screenshots/superadmin/<slug>-<theme>-<w>.png
import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { BASE, login, log, withBrowserLock } from "./superadmin-d-live-lib.mts";

const PAGES: Record<string, string> = {
  overview: "/super-admin", tenants: "/super-admin/tenants", "tenants-new": "/super-admin/tenants/new", analytics: "/super-admin/analytics",
  support: "/super-admin/support", moderation: "/super-admin/moderation", observability: "/super-admin/observability", billing: "/super-admin/billing",
  audit: "/super-admin/audit", settings: "/super-admin/settings", "settings-staff": "/super-admin/settings/staff",
  "settings-announcements": "/super-admin/settings/announcements", "settings-seeds": "/super-admin/settings/seeds",
  "settings-marketing": "/super-admin/settings/marketing", "settings-legal": "/super-admin/settings/marketing/legal",
  "settings-features": "/super-admin/settings/features", "settings-billing": "/super-admin/settings/billing", system: "/super-admin/system",
  "settings-system-health": "/super-admin/settings/system-health", "settings-legal-acceptance": "/super-admin/settings/legal-acceptance",
  "not-found": "/super-admin/does-not-exist",
};
const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const themes = (args.find((a) => a.startsWith("--theme="))?.slice(8).split(",") ?? ["light", "dark"]) as ("light" | "dark")[];
const widths = (args.find((a) => a.startsWith("--widths="))?.slice(9).split(",").map(Number) ?? [1440, 1280, 1024, 768, 390]);
const force = args.includes("--force");
const axeSrc = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const out = "../docs/screenshots/superadmin";
mkdirSync(out, { recursive: true });
type AxeWin = { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { target: unknown[]; any?: { data?: { fgColor?: string; bgColor?: string; contrastRatio?: number } }[] }[] }[] }> } };

await withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    for (const theme of themes) {
      const ctx = await browser.newContext({ reducedMotion: "reduce", bypassCSP: true });
      await ctx.addCookies([{ name: "dash-theme", value: theme, domain: new URL(BASE).hostname, path: "/" }]);
      await ctx.addInitScript("window.__name = window.__name || ((f) => f);");
      let page = await ctx.newPage();
      page.setDefaultTimeout(120000);
      await login(page);
      const pages: Record<string, string> = { ...PAGES };
      await page.goto(BASE + "/super-admin/tenants", { waitUntil: "load" });
      const tHref = await page.locator('a[href^="/super-admin/tenants/"]:not([href$="/new"])').evaluateAll((els) => (els as HTMLAnchorElement[]).map((e) => e.getAttribute("href") as string).find((h) => !/demo/i.test(h) && h.split("/").length === 4) ?? null).catch(() => null);
      if (tHref) pages["tenant-detail"] = tHref;
      await page.goto(BASE + "/super-admin/support", { waitUntil: "load" });
      const sHref = await page.locator('a[href^="/super-admin/support/"]').first().getAttribute("href").catch(() => null);
      if (sHref) pages["support-ticket"] = sHref;
      for (const [slug, path] of Object.entries(pages)) {
        if (only.length && !only.includes(slug)) continue;
        for (const w of widths) {
          const file = `${out}/${slug}-${theme}-${w}.png`;
          if (!force && existsSync(file)) continue;
          try {
            await page.setViewportSize({ width: w, height: 900 });
            let res = await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 }).catch(() => null);
            if (!res) { await page.waitForTimeout(3000); res = await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 }).catch(() => null); }
            await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
            await page.waitForTimeout(1200);
            const probe = await page.evaluate((vwTouch) => {
              const vw = innerWidth;
              const inScroller = (el: Element) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === "auto" || o === "scroll" || o === "hidden") && p.scrollWidth > p.clientWidth + 1 && p !== document.body && p !== document.documentElement) return true; } return false; };
              const offenders = Array.from(document.querySelectorAll("body *")).filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1 && !inScroller(el); }).slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(" ").slice(0, 3).join(".")}@${Math.round(el.getBoundingClientRect().right)}`);
              const small = vwTouch ? Array.from(document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]")).filter((e) => { const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && !(e as HTMLInputElement).disabled && (r.height < 43.5 || r.width < 43.5) && !(e.className?.toString().includes("sr-only")); }).slice(0, 6).map((e) => `${e.tagName.toLowerCase()}:${(e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 22)}:${Math.round((e as HTMLElement).getBoundingClientRect().width)}x${Math.round((e as HTMLElement).getBoundingClientRect().height)}`) : [];
              return { docOverflow: document.documentElement.scrollWidth > vw + 1, offenders, small, dark: document.documentElement.classList.contains("dark") };
            }, w <= 768);
            await page.addScriptTag({ content: axeSrc }).catch(() => {});
            const axe = await page.evaluate(async () => {
              try {
                const r = await (window as unknown as AxeWin).axe.run(document, { resultTypes: ["violations"] });
                return r.violations.map((v) => ({ id: v.id, n: v.nodes.length, t: String(v.nodes[0]?.target?.[0] ?? "").slice(0, 70), c: v.id === "color-contrast" ? v.nodes.slice(0, 3).map((n) => ({ t: String(n.target[0]).slice(0, 60), d: n.any?.[0]?.data })) : undefined }));
              } catch (e) { return [{ id: "axe-error", n: 0, t: String(e).slice(0, 80) }]; }
            });
            await page.addStyleTag({ content: ".h-screen{height:auto!important;overflow:visible!important}.h-screen main,.h-screen>div{overflow:visible!important;min-width:0!important;max-width:100vw!important}" });
            await page.screenshot({ path: file, fullPage: true });
            log({ slug, theme, w, status: res?.status() ?? 0, themeOk: probe.dark === (theme === "dark"), docOverflow: probe.docOverflow, offenders: probe.offenders, small: probe.small, axe: axe.filter((a) => a.id !== "label-content-name-mismatch" || true) });
          } catch (e) {
            log({ slug, theme, w, error: String(e).slice(0, 160) });
            if (page.isClosed() || /crash|closed/i.test(String(e))) { await page.close().catch(() => {}); page = await ctx.newPage(); page.setDefaultTimeout(120000); }
          }
        }
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
});

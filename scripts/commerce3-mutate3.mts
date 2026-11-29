// DEV-ONLY: REAL mutating pass on the THROWAWAY tenant cmrc3 only (refuses any other host).
import { chromium, type Page } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
const base = "http://cmrc3.localhost:3000";
if (!base.includes("cmrc3")) throw new Error("throwaway only");
const auth = "../docs/screenshots/dashboard/.auth-cmrc3.json";
const out = "../docs/screenshots/dashboard/commerce3-flow";
mkdirSync(out, { recursive: true });
const log = (...a: unknown[]) => console.log(...a);
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: auth, acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  const page: Page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  const settle = async () => {
    await page.waitForTimeout(1200);
    await page.waitForFunction(() => !document.querySelector("[aria-busy=true], .animate-pulse"), null, { timeout: 90000 }).catch(() => {});
  };
  const shot = (n: string) => page.screenshot({ path: `${out}/${n}.png`, fullPage: true });
  const toasts = async () => (await page.locator("[data-sonner-toast]").allInnerTexts()).map((t) => t.replace(/\n/g, " "));
  const step = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); log("OK  ", name); } catch (e) { log("FAIL", name, String(e).split("\n")[0].slice(0, 200)); await shot("fail-" + name.replace(/\W+/g, "-")).catch(() => {}); }
  };
  const rowMenu = async (name: RegExp) => { await page.getByRole("button", { name }).first().click(); };


  await step("bundle edit", async () => {
    await page.goto(base + "/dashboard/bundles", { waitUntil: "load", timeout: 240000 }); await settle();
    log("  bundle rows:", await page.getByText("C3 Test Bundle").count(), "price shown", await page.getByText("$12.34").count(), await page.getByText("$10.05").count());
    await rowMenu(/Actions for bundle C3 Test Bundle/);
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await page.waitForURL((u) => u.pathname.endsWith("/edit")); await settle();
    log("  price field value:", await page.locator("#b-price").inputValue());
    await shot("bundle-edit-loaded");
    await page.fill("#b-price", "11.20");
    await page.locator("#b-price").blur();
    log("  after fill:", await page.locator("#b-price").inputValue(), "dirty/save disabled:", await page.getByRole("button", { name: "Save bundle" }).isDisabled());
    await page.getByRole("button", { name: "Save bundle" }).click();
    await page.waitForTimeout(8000);
    log("  url:", page.url(), await toasts());
    await shot("bundle-edit-after-save");
  });
  await step("bundle deactivate+delete", async () => {
    await page.goto(base + "/dashboard/bundles", { waitUntil: "load", timeout: 240000 }); await settle();
    await rowMenu(/Actions for bundle C3 Test Bundle/);
    await page.getByRole("menuitem", { name: "Deactivate" }).click(); await page.waitForTimeout(3500);
    log("  inactive:", await page.getByText("Inactive").count());
    await rowMenu(/Actions for bundle C3 Test Bundle/);
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete bundle" }).click();
    await page.waitForTimeout(3500); await settle();
    log("  left:", await page.getByText("C3 Test Bundle").count());
  });
  await step("subscribers export", async () => {
    await page.goto(base + "/dashboard/subscribers", { waitUntil: "load", timeout: 240000 }); await settle();
    log("  rows:", await page.locator("tbody tr").count(), "buttons:", await page.getByRole("button", { name: /Export/ }).allInnerTexts());
    const dlP = page.waitForEvent("download", { timeout: 45000 });
    await page.getByRole("button", { name: /Export CSV/ }).first().click();
    await page.waitForTimeout(3000); log("  toasts:", await toasts());
    const dl = await dlP; const p = out + "/subs.csv"; await dl.saveAs(p);
    const lines = readFileSync(p, "utf8").trim().split("\n");
    log("  csv data rows:", lines.length - 1, "table rows:", await page.locator("tbody tr").count(), dl.suggestedFilename());
  });
} finally { await browser.close(); }

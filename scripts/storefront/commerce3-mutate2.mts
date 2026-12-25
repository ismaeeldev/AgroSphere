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


  await step("discount delete C3TEST15", async () => {
    await page.goto(base + "/dashboard/discounts", { waitUntil: "load", timeout: 240000 }); await settle();
    log("  rows:", await page.getByText("C3TEST15").count());
    if (await page.getByText("C3TEST15").count()) {
      await rowMenu(/Actions for code C3TEST15/i);
      log("  menu:", await page.getByRole("menuitem").allInnerTexts());
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page.getByRole("button", { name: "Delete code" }).click();
      await page.waitForTimeout(3500); await settle();
      log("  left:", await page.getByText("C3TEST15").count(), await toasts());
    }
  });
  await step("category create/edit/delete", async () => {
    await page.goto(base + "/dashboard/categories", { waitUntil: "load", timeout: 240000 }); await settle();
    await page.getByRole("button", { name: "Add Category" }).click();
    await page.fill("#category-name", "C3 Test Cat");
    await page.getByRole("button", { name: /icon|Choose/i }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    await shot("category-icon-open");
    await page.getByRole("group", { name: /icon/i }).getByRole("button").nth(1).click();
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "Create category" }).click();
    await page.getByText("C3 Test Cat").first().waitFor(); log("  created; toasts:", await toasts());
    await settle();
    await rowMenu(/Actions for C3 Test Cat/);
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await page.fill("#category-name", "C3 Test Cat B");
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByText("C3 Test Cat B").first().waitFor();
    await settle();
    await rowMenu(/Actions for C3 Test Cat B/);
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).last().click();
    await page.waitForTimeout(3000); await settle();
    log("  cat rows left:", await page.getByText("C3 Test Cat B").count());
  });
  await step("bundle edit", async () => {
    await page.goto(base + "/dashboard/bundles", { waitUntil: "load", timeout: 240000 }); await settle();
    log("  bundle rows:", await page.getByText("C3 Test Bundle").count(), "price shown", await page.getByText("$12.34").count(), await page.getByText("$10.05").count());
    await rowMenu(/Actions for bundle C3 Test Bundle/);
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await page.waitForURL((u) => u.pathname.endsWith("/edit")); await settle();
    log("  price field value:", await page.locator("#b-price").inputValue());
    await shot("bundle-edit-loaded");
    await page.fill("#b-price", "10.05");
    await page.locator("#b-price").blur();
    log("  after fill:", await page.locator("#b-price").inputValue(), "dirty/save disabled:", await page.getByRole("button", { name: "Save bundle" }).isDisabled());
    await page.getByRole("button", { name: "Save bundle" }).click();
    await page.waitForTimeout(8000);
    log("  url:", page.url(), await toasts());
    await shot("bundle-edit-after-save");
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

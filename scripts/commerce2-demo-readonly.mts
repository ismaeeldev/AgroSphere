// DEV-ONLY: READ-ONLY interaction + number verification against the demo tenant (no mutation: dialogs are cancelled).
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://demo.localhost:3000";
const auth = "../docs/screenshots/dashboard/.auth.json";
const log = (...a: unknown[]) => console.log(...a);
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: auth, acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  const rows = () => page.locator("table tbody tr").count();
  await page.goto(base + "/dashboard/products", { waitUntil: "load", timeout: 240000 });
  await page.waitForSelector("table tbody tr");
  log("products rows", await rows());

  // status chip toggle
  await page.getByRole("button", { name: "Filter by status: Active" }).first().click();
  await page.waitForTimeout(1500);
  log("after chip click url", page.url().replace(base, ""));
  await page.getByRole("button", { name: "Filter by status: Active" }).first().click();
  await page.waitForTimeout(1500);
  log("after chip toggle off url", page.url().replace(base, ""));

  // search + clear
  await page.getByRole("searchbox").first().fill("agri").catch(async () => { await page.getByPlaceholder("Search by name…").fill("agri"); });
  await page.waitForTimeout(3500);
  log("search agri rows", await rows(), page.url().replace(base, ""));
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await page.waitForTimeout(2500);
  log("cleared url", page.url().replace(base, ""), "rows", await rows());

  // row menu + stock dialog (cancel)
  const menuBtn = page.getByRole("button", { name: /^Actions for / }).first();
  const menuName = await menuBtn.getAttribute("aria-label");
  await menuBtn.click();
  const items = await page.getByRole("menuitem").allTextContents();
  log("row menu", menuName, items);
  await page.getByRole("menuitem", { name: "Update stock" }).click();
  await page.waitForSelector("[role=dialog]");
  log("dialog open", await page.getByRole("dialog").innerText().then((t) => t.replace(/\n/g, " | ")));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  log("dialog closed", (await page.getByRole("dialog").count()) === 0, "focus label:", await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName));

  // saved views
  await page.getByRole("button", { name: /Views/ }).first().click();
  const preset = page.getByText("Low stock", { exact: true }).first();
  log("views popover shows presets", await preset.isVisible());
  await preset.click();
  await page.waitForTimeout(3000);
  log("low-stock preset url", page.url().replace(base, ""), "rows", await rows());
  await page.goto(base + "/dashboard/products", { waitUntil: "load" });
  await page.waitForSelector("table tbody tr");

  // density + columns
  await page.getByRole("button", { name: "Compact" }).click();
  log("compact row h", await page.locator("table tbody tr").first().evaluate((e) => Math.round(e.getBoundingClientRect().height)));
  await page.getByRole("button", { name: "Default" }).click();

  // export CSV (full filtered set) -> parse and compare to API numbers
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.getByRole("button", { name: /Export CSV/ }).first().click()]);
  const path = await dl.path();
  const csv = readFileSync(path!, "utf8");
  const lines = csv.trim().split(/\r?\n/);
  log("export file", dl.suggestedFilename(), "lines", lines.length - 1, "header", lines[0]);
  const api = await ctx.request.get(base + "/api/dashboard/products?page=1&pageSize=100");
  const j = await api.json();
  log("api total", j.total, "counts", JSON.stringify(j.counts), "stockValue", JSON.stringify(j.stockValue));
  // independent stock value from the paged rows (active only), integer cents
  const live = (j.products as { price: number; stock: number; isActive: boolean; archivedAt: string | null; currency: string }[]).filter((p) => p.isActive && !p.archivedAt);
  const cents = live.reduce((s, p) => s + Math.round(p.price * 100) * p.stock, 0);
  log("independent active stock value cents", cents, "rows used", live.length, "of", j.products.length);
  const shown = (await page.locator("text=Stock value (active)").first().innerText()).replace(/\n/g, " ");
  log("ui stock value text", shown);
  log("counts sum reconciles", j.counts.all === j.counts.active + j.counts.inactive + j.counts.archived, "export rows == counts.all", lines.length - 1 === j.counts.all);
} finally { await browser.close(); }

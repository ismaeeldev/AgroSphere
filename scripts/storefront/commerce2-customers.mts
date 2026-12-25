// DEV-ONLY: customers interaction pass; block/unblock mutates ONLY the throwaway tenant cmrc2.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const base = "http://cmrc2.localhost:3000";
const out = "../docs/screenshots/dashboard/commerce2-flow";
const b = await chromium.launch();
const c = await b.newContext({ storageState: "../docs/screenshots/dashboard/.auth-cmrc2.json", acceptDownloads: true, viewport: { width: 1440, height: 900 } });
const page = await c.newPage(); page.setDefaultTimeout(180000);
const log = (...a: unknown[]) => console.log(...a);
const rows = () => page.locator("table tbody tr").count();
await page.goto(base + "/dashboard/customers", { waitUntil: "load", timeout: 240000 });
await page.waitForSelector("table tbody tr");
const api = await (await c.request.get(base + "/api/dashboard/customers?page=1&pageSize=100", { timeout: 120000 })).json();
log("api total", api.total, "rows", api.customers.length, "currency", api.currency);
// sort by total spend desc (header click twice) -> url
await page.getByRole("button", { name: /Total spend/ }).first().click().catch(async () => { await page.getByText("Total spend", { exact: true }).first().click(); });
await page.waitForTimeout(3500); log("sort url", page.url().replace(base, ""));
// views preset
await page.getByRole("button", { name: /Views/ }).first().click();
await page.getByText("Repeat buyers (5+ orders)").click(); await page.waitForTimeout(5000);
log("preset url", page.url().replace(base, ""), "rows", await rows());
await page.getByRole("button", { name: "Clear filters" }).first().click(); await page.waitForTimeout(4000);
log("cleared", page.url().replace(base, ""), "rows", await rows());
// search
await page.getByPlaceholder("Name or email…").fill("zzzz-no-match"); await page.waitForTimeout(5000);
log("no-match text:", (await page.locator("table, [role=status]").first().innerText()).replace(/\n+/g, " ").slice(0, 160));
await page.screenshot({ path: `${out}/customers-empty-filtered.png`, fullPage: true });
await page.getByRole("button", { name: "Clear filters" }).first().click(); await page.waitForTimeout(4000);
// date range preset
// row menu
const first = page.getByRole("button", { name: /^Actions for / }).first();
await first.click(); log("menu", await page.getByRole("menuitem").allTextContents()); await page.keyboard.press("Escape");
log("focus back on trigger:", await page.evaluate(() => document.activeElement?.getAttribute("aria-label")));
// export
const dlp = page.waitForEvent("download", { timeout: 120000 });
await page.getByRole("button", { name: /Export CSV/ }).first().click();
const dl = await dlp; const lines = readFileSync((await dl.path())!, "utf8").trim().split(/\r?\n/);
log("export", dl.suggestedFilename(), "data lines", lines.length - 1, "header", lines[0]);
// detail + block/unblock
const withOrders = api.customers.find((x: { orderCount: number; email: string }) => x.orderCount > 0 && !x.email.startsWith("deleted-user-")) ?? api.customers[0];
await page.goto(`${base}/dashboard/customers/${withOrders.id}`, { waitUntil: "load" });
await page.getByRole("button", { name: "Block customer" }).waitFor();
log("detail stats:", (await page.locator("dl").first().innerText()).replace(/\n+/g, " | "));
await page.screenshot({ path: `${out}/customer-detail.png`, fullPage: true });
await page.getByRole("button", { name: "Block customer" }).click();
await page.getByRole("alertdialog").getByRole("button", { name: "Block customer" }).click();
await page.getByRole("button", { name: "Unblock customer" }).waitFor();
log("blocked; toasts", await page.locator("[data-sonner-toast]").allInnerTexts());
await page.goto(base + "/dashboard/customers?q=" + encodeURIComponent(withOrders.email), { waitUntil: "load" }); await page.waitForTimeout(4000);
log("list shows Blocked:", await page.getByText("Blocked").first().isVisible());
await page.goto(`${base}/dashboard/customers/${withOrders.id}`, { waitUntil: "load" });
await page.getByRole("button", { name: "Unblock customer" }).click();
await page.getByRole("button", { name: "Block customer" }).waitFor();
log("unblocked ok");
// order history row menu
await page.getByRole("button", { name: /^Actions for order/ }).first().click(); log("order menu", await page.getByRole("menuitem").allTextContents());
await b.close();

// DEV-ONLY: REAL mutating pass on the THROWAWAY tenant cmrc2 only (refuses any other host).
import { chromium, type Page } from "playwright";
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
const base = "http://cmrc2.localhost:3000";
if (!base.includes("cmrc2")) throw new Error("throwaway only");
const auth = "../docs/screenshots/dashboard/.auth-cmrc2.json";
const out = "../docs/screenshots/dashboard/commerce2-flow";
mkdirSync(out, { recursive: true });
const tmp = process.env.TMPDIR_FIX ?? "C:/Users/User/AppData/Local/Temp/claude/d--WEB-DEV-AgroSphere-FYP/07b469f2-282c-4220-9fb1-4d0ab5597b58/scratchpad";
mkdirSync(tmp, { recursive: true });
const log = (...a: unknown[]) => console.log(...a);
// 400x400 PNG, flat green with a gradient row pattern
function png(w: number, h: number): Buffer {
  const crc = (b: Buffer) => { let c, t = 0xffffffff; for (let n = 0; n < b.length; n++) { c = (t ^ b[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t = (t >>> 8) ^ c; } return (t ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 40 + (x % 120); raw[o + 1] = 120 + (y % 100); raw[o + 2] = 60; } }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
writeFileSync(`${tmp}/qa2-product.png`, png(400, 400));
const LONG = "QA2 Extra Long Product Name For Truncation Testing Across Table Cards And Dialogs 0123456789";
const DESC = "This throwaway product exists only to verify the commerce dashboard forms. It has a long enough description to satisfy the twenty word minimum rule that the form enforces before saving.";
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: auth, acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  const page: Page = await ctx.newPage();
  page.setDefaultTimeout(120000);
  const toasts = async () => (await page.locator("[data-sonner-toast]").allInnerTexts()).map((t) => t.replace(/\n/g, " "));
  const shot = (n: string) => page.screenshot({ path: `${out}/${n}.png`, fullPage: true });
  const settle = (ms = 2500) => page.waitForTimeout(ms);

  // 1. new product: empty submit shows inline errors and focuses the first invalid field
  await page.goto(base + "/dashboard/products/new", { waitUntil: "load", timeout: 240000 });
  await page.getByRole("button", { name: "Create product" }).click();
  await settle(1500);
  log("empty submit: alerts", await page.locator("[role=alert]").allInnerTexts().then((a) => a.map((s) => s.replace(/\n/g, " ")).filter(Boolean)));
  log("focus after empty submit:", await page.evaluate(() => document.activeElement?.id + " " + (document.activeElement as HTMLInputElement)?.getAttribute("aria-invalid")));
  await shot("new-errors");

  // 2. fill and create
  await page.getByLabel("Name", { exact: false }).first().fill(LONG);
  await page.getByLabel("Description").fill(DESC);
  await page.getByLabel("Category").click(); await page.keyboard.press("ArrowDown");
  await page.locator("[role=listbox] [role=option]").first().click();
  const price = page.getByLabel("Price");
  await price.fill("19.995");
  log("price field after 19.995 typing:", await price.inputValue(), "aria-invalid", await price.getAttribute("aria-invalid"));
  await price.fill("1,234.5");
  await price.blur();
  log("price field blur:", await price.inputValue());
  await price.fill("19.99");
  await page.getByLabel("Starting stock").fill("12");
  await page.getByLabel("Starting stock").blur();
  await page.locator("#product-image-add").setInputFiles(`${tmp}/qa2-product.png`);
  await page.waitForSelector("ul[aria-label='Product images'] img", { timeout: 120000 });
  log("image uploaded; toasts:", await toasts());
  await shot("new-filled");
  await page.getByRole("button", { name: "Create product" }).click();
  await page.waitForURL((u) => u.pathname === "/dashboard/products", { timeout: 120000 });
  log("created; toasts:", await toasts(), page.url().replace(base, ""));

  // 3. list: find it
  await page.getByPlaceholder("Search by name…").fill("QA2 Extra");
  await settle(5000);
  const row = page.locator("table tbody tr", { hasText: "QA2 Extra" }).first();
  log("row text:", (await row.innerText()).replace(/\n+/g, " | "));
  await shot("list-after-create");

  // 4. edit
  await row.getByRole("link").first().click();
  await page.waitForURL(/\/edit$/, { timeout: 120000 });
  await page.waitForSelector("#product-panel-details form", { timeout: 120000 });
  await settle(2000);
  log("edit price shown:", await page.getByLabel("Price").inputValue(), "stock hint present:", await page.getByText("Change stock with Update stock").isVisible());
  await page.getByLabel("Price").fill("24.50");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL((u) => u.pathname === "/dashboard/products", { timeout: 120000 });
  log("edited; toasts:", await toasts());
  await page.getByPlaceholder("Search by name…").fill("QA2 Extra");
  await settle(5000);
  log("row after edit:", (await page.locator("table tbody tr", { hasText: "QA2 Extra" }).first().innerText()).replace(/\n+/g, " | "));

  const rowMenu = async (item: string) => {
    await page.locator("table tbody tr", { hasText: "QA2 Extra" }).first().getByRole("button", { name: /^Actions for/ }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  // 5. update stock
  await rowMenu("Update stock");
  await page.getByLabel("Units in stock").fill("30");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await settle(6000);
  log("after stock:", await toasts(), (await page.locator("table tbody tr", { hasText: "QA2 Extra" }).first().innerText()).replace(/\n+/g, " | "));
  // 6. deactivate then activate
  await rowMenu("Deactivate"); await settle(6000);
  log("deactivate:", await toasts(), (await page.locator("table tbody tr", { hasText: "QA2 Extra" }).first().innerText()).replace(/\n+/g, " | "));
  await rowMenu("Activate"); await settle(6000);
  log("activate:", await toasts());
  // 7. archive (confirm) then restore
  await rowMenu("Archive");
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
  await settle(6000);
  log("archive:", await toasts());
  await page.getByRole("button", { name: /^Archived/ }).click(); await settle(5000);
  await rowMenu("Restore"); await settle(6000);
  log("restore:", await toasts());
  await page.getByRole("button", { name: /^All/ }).first().click(); await settle(4000);
  // 8. delete
  await rowMenu("Delete");
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete product" }).click();
  await settle(7000);
  log("delete:", await toasts());
  await page.getByPlaceholder("Search by name…").fill("QA2 Extra"); await settle(5000);
  log("rows left matching QA2:", await page.locator("table tbody tr", { hasText: "QA2 Extra" }).count());
  await shot("list-after-delete");
} finally { await browser.close(); }

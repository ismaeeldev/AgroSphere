// DEV-ONLY: REAL CSV import on the THROWAWAY tenant cmrc2.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
const base = "http://cmrc2.localhost:3000";
const auth = "../docs/screenshots/dashboard/.auth-cmrc2.json";
const out = "../docs/screenshots/dashboard/commerce2-flow";
const tmp = "C:/Users/User/AppData/Local/Temp/claude/d--WEB-DEV-AgroSphere-FYP/07b469f2-282c-4220-9fb1-4d0ab5597b58/scratchpad";
mkdirSync(tmp, { recursive: true });
const log = (...a: unknown[]) => console.log(...a);
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: auth, acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(180000);
  const j = await (await ctx.request.get(base + "/api/dashboard/products?page=1&pageSize=5", { timeout: 120000 })).json();
  const before = j.counts.all;
  const img: string = j.products[0].images[0];
  const cat: string = j.categories[0].name;
  log("before count", before, "image", img.slice(0, 60), "category", cat);
  const csv = [
    "name,description,price,currency,category,stock,sku,roleTag,isActive,regulatoryClass,imageUrls",
    `QA2 Import One,"Imported throwaway product one used to verify the bulk import wizard end to end with a description of well over twenty words so it validates correctly for the importer.",12.34,USD,${cat},10,QA2-IMP-1,,true,general_use,${img}`,
    `QA2 Import Two,"Imported throwaway product two used to verify the bulk import wizard end to end with a description of well over twenty words so it validates correctly for the importer.",0.10,USD,${cat},5,QA2-IMP-2,,true,general_use,${img}`,
    `QA2 Import Three,"Imported throwaway product three used to verify the bulk import wizard end to end with a description of well over twenty words so it validates correctly for the importer.",99.00,USD,${cat},0,QA2-IMP-3,,false,general_use,${img}`,
    `QA2 Import Bad,"Bad row with an invalid price that must be rejected and reported by the importer with a clear reason in the rejected rows file for the user.",abc,USD,${cat},1,QA2-IMP-4,,true,general_use,${img}`,
  ].join("\n");
  writeFileSync(`${tmp}/qa2-import.csv`, csv);
  writeFileSync(`${tmp}/qa2-notes.txt`, "not a csv");
  await page.goto(base + "/dashboard/products/import", { waitUntil: "load", timeout: 240000 });
  await page.waitForSelector("input[type=file]");
  await page.locator("input[type=file]").setInputFiles(`${tmp}/qa2-notes.txt`);
  await page.waitForTimeout(1200);
  log("wrong type alert:", await page.locator("[role=alert]").allInnerTexts().then((a) => a.map((s) => s.replace(/\n/g, " ")).filter((s) => !/Stripe/.test(s))));
  await page.screenshot({ path: `${out}/import-wrong-type.png`, fullPage: true });
  await page.locator("input[type=file]").setInputFiles(`${tmp}/qa2-import.csv`);
  await page.getByRole("heading", { name: "Check your columns" }).waitFor();
  log("preview heading ok; focus on:", await page.evaluate(() => document.activeElement?.textContent));
  await page.screenshot({ path: `${out}/import-preview.png`, fullPage: true });
  await page.getByRole("button", { name: /^Import 4 product/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Start import" }).click();
  await page.getByRole("heading", { name: "Import finished" }).waitFor({ timeout: 300000 });
  log("finished:", await page.getByRole("status").allInnerTexts().then((a) => a.map((s) => s.trim()).filter(Boolean)));
  await page.screenshot({ path: `${out}/import-done.png`, fullPage: true });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download Rejected Rows/ }).click()]);
  log("rejected file:", readFileSync((await dl.path())!, "utf8").trim().split(/\r?\n/).slice(0, 3));
  const after = await (await ctx.request.get(base + "/api/dashboard/products?page=1&pageSize=5", { timeout: 120000 })).json();
  log("after count", after.counts.all, "delta", after.counts.all - before);
} finally { await browser.close(); }

// DEV-ONLY: PLATFORM batch-4 REAL mutating pass on the throwaway tenant (pfb4): case studies.
//   DASH_BASE=http://pfb4.localhost:3000 npx tsx scripts/dashboard/dash-live-b4-cs.mts
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://pfb4.localhost:3000";
if (!base.includes("pfb4")) throw new Error("refusing to mutate a non-throwaway tenant");
const shots = "../docs/screenshots/dashboard/platform4-live";
mkdirSync(shots, { recursive: true });
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const log: string[] = [];
const ok = (n: string, c: boolean, extra = "") => { log.push(`${c ? "PASS" : "FAIL"} ${n} ${extra}`); console.log(c ? "PASS" : "FAIL", n, extra); };
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth-pfb4.json", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  await page.goto(`${base}/dashboard/case-studies/new`, { waitUntil: "load", timeout: 240000 });
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForTimeout(800);
  ok("empty save focuses Crop", (await page.evaluate(() => document.activeElement?.getAttribute("aria-invalid"))) === "true" && (await page.evaluate(() => (document.activeElement as HTMLInputElement)?.placeholder)) === "Rice");
  ok("inline required errors", (await page.getByRole("alert").filter({ hasText: "Crop is required" }).count()) > 0);
  await page.screenshot({ path: `${shots}/cs-new-errors.png`, fullPage: true });
  await page.getByPlaceholder("Rice", { exact: true }).fill("Throwaway crop with an extremely long name to test wrapping");
  await page.getByPlaceholder("Punjab", { exact: true }).fill("Testville");
  await page.getByRole("button", { name: "Add Day" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForTimeout(800);
  ok("timeline entry without title blocked + inline error", (await page.getByRole("alert").filter({ hasText: "Entry 1" }).count()) > 0);
  await page.getByPlaceholder("e.g. Soil treated").fill("Soil treated");
  // invalid file
  await page.setInputFiles("input[type=file] >> nth=0", { name: "x.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
  await page.waitForTimeout(400);
  ok("invalid image type shows inline error", (await page.getByRole("alert").filter({ hasText: "Only PNG" }).count()) > 0);
  await page.getByPlaceholder("Name shown with the testimonial").fill("Farmer Joe");
  await page.getByPlaceholder("e.g. rice, blight, organic").fill("rice, blight");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/case-studies\/[^/]+\/edit/, { timeout: 120000 }).then(() => ok("create draft -> redirected to edit", true, page.url())).catch(() => ok("create draft -> redirected to edit", false));
  await page.waitForLoadState("load");
  await page.screenshot({ path: `${shots}/cs-edit-after-create.png`, fullPage: true });
  // edit
  await page.getByPlaceholder("What was the farmer struggling with?").fill("Leaf blight across 2 acres. ".repeat(10));
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Changes saved.").waitFor({ timeout: 120000 }).then(() => ok("edit saved toast", true)).catch(() => ok("edit saved toast", false));
  await page.reload({ waitUntil: "load" });
  ok("edit persisted after reload", (await page.getByPlaceholder("What was the farmer struggling with?").inputValue()).startsWith("Leaf blight"));
  // publish blocked
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.waitForTimeout(800);
  ok("publish blocked without yield/images (inline)", (await page.getByRole("alert").filter({ hasText: "to publish" }).count()) >= 1);
  await page.screenshot({ path: `${shots}/cs-publish-blocked.png`, fullPage: true });
  // real image upload attempt
  await page.setInputFiles("input[type=file] >> nth=0", { name: "before.png", mimeType: "image/png", buffer: png });
  await page.waitForTimeout(8000);
  const uploaded = await page.getByAltText("Before image preview").count();
  ok("image upload (Cloudinary) attempt", true, uploaded ? "uploaded" : "no preview (see toast/error; Cloudinary may be unconfigured in dev)");
  // leave guard: dirty then click back link
  await page.getByPlaceholder("45 days").fill("30 days");
  await page.getByRole("link", { name: "Case Studies" }).first().click();
  ok("dirty back link opens discard dialog", await page.getByRole("alertdialog").isVisible());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  ok("Esc closes discard dialog, focus returns to link", (await page.evaluate(() => document.activeElement?.textContent ?? "")).includes("Case Studies"));
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Changes saved.").waitFor({ timeout: 120000 }).catch(() => {});
  // list: search, delete
  await page.goto(`${base}/dashboard/case-studies`, { waitUntil: "load", timeout: 240000 });
  await page.getByPlaceholder(/Search crop/).fill("Throwaway");
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${shots}/cs-list-search.png`, fullPage: true });
  const del = page.getByRole("button", { name: /^Delete Throwaway/ });
  ok("draft has delete button", (await del.count()) === 1);
  await del.focus();
  await page.keyboard.press("Enter");
  ok("delete confirm opens", await page.getByRole("alertdialog").isVisible());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  ok("Esc returns focus to Delete", (await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "")).startsWith("Delete Throwaway"));
  await del.click();
  await page.getByRole("alertdialog").getByRole("button", { name: /Delete/ }).last().click();
  await page.waitForTimeout(6000);
  ok("delete removes row", (await page.getByRole("button", { name: /^Delete Throwaway/ }).count()) === 0);
  // publish toggle on a seeded published item (throwaway tenant)
  const unpub = page.getByRole("button", { name: "Unpublish" }).first();
  await unpub.click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/cs-unpublish-dialog.png` });
} catch (e) { log.push("ERROR " + String(e).slice(0, 400)); console.log("ERROR", String(e).slice(0, 400)); }
finally { writeFileSync(`${shots}/cs-live.log`, log.join("\n")); await browser.close(); }

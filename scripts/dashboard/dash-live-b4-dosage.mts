// DEV-ONLY: PLATFORM batch-4 REAL mutating pass on throwaway tenant pfb4: dosage crops, products, severity.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://pfb4.localhost:3000";
if (!base.includes("pfb4")) throw new Error("refusing to mutate a non-throwaway tenant");
const shots = "../docs/screenshots/dashboard/platform4-live";
mkdirSync(shots, { recursive: true });
const log: string[] = [];
const ok = (n: string, c: boolean, extra = "") => { log.push(`${c ? "PASS" : "FAIL"} ${n} ${extra}`); console.log(c ? "PASS" : "FAIL", n, extra); };
const NAME = "Throwaway Sorghum variety with a very long crop name here";
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth-pfb4.json", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  const active = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 40) || document.activeElement?.tagName);
  const pickIcon = async () => {
    await page.getByRole("dialog").getByRole("button", { name: "Choose an icon" }).click();
    await page.locator('[aria-label^="Choose a crop icon"] button').first().click();
    await page.keyboard.press("Escape");
  };
  // ---- crops
  await page.goto(`${base}/dashboard/dosage-calculator/crops`, { waitUntil: "load", timeout: 240000 });
  await page.getByRole("button", { name: "Add Crop" }).first().waitFor();
  // clean up a leftover from an earlier aborted run (throwaway tenant only)
  await page.evaluate(async () => {
    const r = await (await fetch("/api/dashboard/dosage-calculator/crops")).json();
    for (const c of r.crops ?? []) if (c.name.startsWith("Throwaway")) await fetch("/api/dashboard/dosage-calculator/crops/" + c.id, { method: "DELETE" });
  });
  await page.reload({ waitUntil: "load" });
  await page.getByTestId("crop-card").first().waitFor();
  const before = await page.getByTestId("crop-card").count();
  await page.getByRole("button", { name: "Add Crop" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Add crop" }).click();
  await page.waitForTimeout(500);
  ok("empty crop submit: name error + focus invalid", (await page.getByRole("alert").filter({ hasText: "Enter a crop name" }).count()) > 0 && (await page.evaluate(() => document.activeElement?.getAttribute("aria-invalid"))) === "true");
  ok("icon error shown", (await page.getByRole("alert").filter({ hasText: "Choose an icon" }).count()) > 0);
  await page.screenshot({ path: `${shots}/dosage-crop-errors.png` });
  await page.getByRole("dialog").getByLabel(/^Name/).fill(NAME);
  await pickIcon();
  await page.getByRole("dialog").getByLabel(/Dose multiplier/).fill("9");
  await page.getByRole("dialog").getByRole("button", { name: "Add crop" }).click();
  await page.waitForTimeout(500);
  ok("multiplier out of range error", (await page.getByRole("dialog").getByRole("alert").count()) > 0);
  await page.getByRole("dialog").getByLabel(/Dose multiplier/).fill("1.3");
  await page.getByRole("dialog").getByRole("button", { name: "Add crop" }).click();
  await page.getByText("Crop added.").waitFor().then(() => ok("crop created", true)).catch(() => ok("crop created", false));
  await page.waitForTimeout(800);
  ok("card count +1", (await page.getByTestId("crop-card").count()) === before + 1);
  ok("focus after dialog close not on body", (await active()) !== "BODY", String(await active()));
  await page.screenshot({ path: `${shots}/dosage-crops-after-create.png`, fullPage: true });
  // duplicate
  await page.getByRole("button", { name: "Add Crop" }).first().click();
  await page.getByRole("dialog").getByLabel(/^Name/).fill(NAME);
  await pickIcon();
  await page.getByRole("dialog").getByRole("button", { name: "Add crop" }).click();
  await page.waitForTimeout(3000);
  ok("duplicate name error inline", (await page.getByRole("dialog").getByRole("alert").count()) > 0);
  await page.screenshot({ path: `${shots}/dosage-crop-duplicate.png` });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  // edit
  await page.getByTestId("crop-card").filter({ hasText: "Throwaway" }).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel(/Dose multiplier/).fill("1.75");
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Crop updated.").waitFor().then(() => ok("crop edited", true)).catch(() => ok("crop edited", false));
  await page.waitForTimeout(600);
  ok("card shows 1.75", (await page.getByTestId("crop-card").filter({ hasText: "Throwaway" }).innerText()).includes("1.75"));
  // delete
  await page.getByTestId("crop-card").filter({ hasText: "Throwaway" }).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  ok("Esc closes delete confirm", (await page.getByRole("alertdialog").count()) === 0);
  await page.getByTestId("crop-card").filter({ hasText: "Throwaway" }).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete crop" }).click();
  await page.getByText(/removed\./).waitFor().then(() => ok("crop deleted", true)).catch(() => ok("crop deleted", false));
  // ---- severity
  await page.goto(`${base}/dashboard/dosage-calculator/severity`, { waitUntil: "load", timeout: 240000 });
  const mod = page.getByLabel("Moderate multiplier");
  await mod.waitFor();
  const orig = await mod.inputValue();
  await mod.fill("9");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForTimeout(500);
  ok("severity invalid inline error", (await page.getByRole("alert").count()) > 0);
  await page.screenshot({ path: `${shots}/dosage-severity-error.png`, fullPage: true });
  await mod.fill("1.9");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Severity multipliers saved.").waitFor().then(() => ok("severity saved", true)).catch(() => ok("severity saved", false));
  await page.reload({ waitUntil: "load" });
  ok("severity persisted 1.9", (await page.getByLabel("Moderate multiplier").inputValue()) === "1.9", `orig ${orig}`);
  await page.getByLabel("Moderate multiplier").fill(orig);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Severity multipliers saved.").waitFor().catch(() => {});
  // ---- products
  await page.goto(`${base}/dashboard/dosage-calculator/products`, { waitUntil: "load", timeout: 240000 });
  await page.getByRole("button", { name: /Products without dosage config/ }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/dosage-products-unconfigured.png`, fullPage: true });
  await page.getByRole("button", { name: "Add Dosage Config" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Add config" }).click();
  await page.waitForTimeout(500);
  ok("products empty submit: errors, focus first invalid", (await page.getByRole("dialog").getByRole("alert").count()) > 0 && (await page.evaluate(() => document.activeElement?.getAttribute("aria-invalid"))) === "true");
  await page.screenshot({ path: `${shots}/dosage-config-errors.png` });
  const cb = page.getByRole("dialog").getByRole("combobox").first();
  await cb.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  ok("product picked via keyboard", (await cb.inputValue()).length > 0, await cb.inputValue());
  await page.getByRole("dialog").getByLabel(/^Base dose/).fill("2.5");
  await page.getByRole("dialog").getByLabel(/^Number of sprays/).fill("2");
  await page.getByRole("dialog").getByRole("button", { name: "Add config" }).click();
  await page.getByText("Dosage config added.").waitFor().then(() => ok("dosage config created", true)).catch(() => ok("dosage config created", false));
  await page.getByRole("button", { name: /^Configured/ }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${shots}/dosage-products-configured.png`, fullPage: true });
  const row = page.getByRole("row").filter({ hasText: "2.5" }).first();
  await row.getByRole("button", { name: /^Edit dosage/ }).click();
  await page.getByRole("dialog").getByLabel(/^Base dose/).fill("3.25");
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Dosage config updated.").waitFor().then(() => ok("dosage config edited", true)).catch(() => ok("dosage config edited", false));
  await page.waitForTimeout(600);
  const row2 = page.getByRole("row").filter({ hasText: "3.25" }).first();
  ok("row shows 3.25", (await row2.count()) === 1);
  await row2.getByRole("button", { name: /^Remove dosage/ }).click();
  await page.getByRole("button", { name: "Remove config" }).click();
  await page.getByText("Dosage config removed.").waitFor().then(() => ok("dosage config removed", true)).catch(() => ok("dosage config removed", false));
} catch (e) { log.push("ERROR " + String(e).slice(0, 500)); console.log("ERROR", String(e).slice(0, 500)); }
finally { writeFileSync(`${shots}/dosage-live.log`, log.join("\n")); await browser.close(); }

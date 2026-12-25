// Agent D live verification of /precision-dose (throwaway tenants only for mutations). Usage: node scripts/_scratch/_d_live.cjs <tenant> [flow]
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const path = require("path");
const tenant = process.argv[2] || "sflite";
const only = process.argv[3] || "all";
const BASE = `http://${tenant}.localhost:3300`;
const SHOTS = path.join(__dirname, "..", "..", "..", "docs", "storefront-shots");
fs.mkdirSync(SHOTS, { recursive: true });
const out = [];
const log = (k, v) => { out.push([k, v]); console.log(k, "=>", typeof v === "string" ? v : JSON.stringify(v)); };

const INIT = `(() => { window.__cls = { total: 0, entries: [] }; new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue; window.__cls.total += e.value; window.__cls.entries.push({ v: +e.value.toFixed(5), t: Math.round(e.startTime) }); } }).observe({ type: 'layout-shift', buffered: true }); })();`;

async function pick(page, group, name) {
  const radio = page.getByRole("radio", { name: new RegExp(name, "i") }).first();
  await radio.waitFor({ state: "visible", timeout: 8000 });
  await radio.click();
}
async function openStep(page, n) {
  const btn = page.locator(`button[aria-controls$="-s${n}-body"]`);
  if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
  await page.waitForTimeout(250);
}
async function setup(page, { crop = "Tomato", product, severity = "Low", area = "4", unit = "acre" }) {
  await page.goto(BASE + "/precision-dose", { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "load" });
  await page.locator(`button[aria-controls$="-s1-body"]`).waitFor({ timeout: 20000 });
  await openStep(page, 1); await pick(page, "crop", crop);
  await openStep(page, 2); await pick(page, "product", product);
  await openStep(page, 3); await pick(page, "sev", severity); await page.waitForTimeout(600);
  return { area, unit };
}
async function fillArea(page, area, unit) {
  await openStep(page, 4);
  await page.getByRole("radio", { name: new RegExp("^" + unit + "$", "i") }).first().click();
  const input = page.locator('input[inputmode="decimal"]').first();
  await input.fill(area);
  await page.waitForTimeout(300);
}
const resultText = async (page) => (await page.locator('[data-testid="dose-result"], [data-testid="dose-refused"]').first().innerText().catch(() => "NO RESULT")).replace(/\s+/g, " ");
const qty = async (page) => (await page.locator('[data-testid="dose-quantity"]').first().innerText().catch(() => "-")).replace(/\s+/g, " ");

(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(INIT);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => log("pageerror", String(e).slice(0, 200)));

    if (only === "all" || only === "golden") {
      // MildewMaster: 600 g/acre base, Tomato 1.25, Low 1.0 => 750 g/acre (cap 900). 4 acres => 3 kg, 6 packs of 500 g, 0 left over.
      await setup(page, { product: "MildewMaster", severity: "Low" });
      await fillArea(page, "4", "acre");
      log("mildew 4ac (expect 3 kg)", await qty(page));
      const t = await resultText(page);
      log("mildew detail", { packs6: /You need 6/.test(t), leftover: /left over/.test(t), tank: /Mix in each 16 L tank/.test(t), disclaimer: /Sample demo guidance/.test(t) });
      await page.screenshot({ path: path.join(SHOTS, "dose-golden-1440-" + tenant + ".png") });
      await fillArea(page, "1", "hectare");
      log("1 hectare (expect 1.85 kg: 750 x 2.471054 = 1853.29 g)", await qty(page));
      await fillArea(page, "8", "kanal");
      log("8 kanal (expect 750 g)", await qty(page));
      await fillArea(page, "160", "marla");
      log("160 marla (expect 750 g)", await qty(page));
      await fillArea(page, "10000", "sq m");
      log("10000 sq m (expect 1.85 kg)", await qty(page));
      await fillArea(page, "4046,856422", "sq m");
      log("4046,856422 sq m comma decimal (expect 750 g)", await qty(page));
      await fillArea(page, "4", "acre");
      await page.getByRole("radio", { name: /^imperial$/i }).click();
      await page.waitForTimeout(250);
      log("imperial 4ac (expect 6.61 lb)", await qty(page));
      await page.screenshot({ path: path.join(SHOTS, "dose-imperial-1440-" + tenant + ".png") });
      await page.getByRole("radio", { name: /^metric$/i }).click();
      // area edge cases
      for (const bad of ["0", "-3", "abc", "1e9", "0.001"]) {
        await fillArea(page, bad, "acre");
        log("bad area " + bad, { refused: (await page.locator('[data-testid="dose-quantity"]').count()) === 0, msg: (await page.locator('[role=alert]').allInnerTexts()).join("|").slice(0, 80) });
      }
      // unit change converts the typed value
      await fillArea(page, "2", "acre");
      await page.getByRole("radio", { name: /^hectare$/i }).first().click();
      log("2 acre -> hectare field value (expect 0.8094)", await page.locator('input[inputmode="decimal"]').first().inputValue());
      // seed treatment on AphidAway (no stage/target needed for seed): 200 mL per 100 kg x 25 kg = 50 mL
      await setup(page, { product: "AphidAway", severity: "Low" });
      await openStep(page, 4);
      await page.getByRole("radio", { name: /Seed treatment/i }).click();
      await page.locator('input[id$="-seed"]').fill("25");
      await page.waitForTimeout(300);
      log("seed 25 kg (expect 50 mL)", await qty(page));
      await page.screenshot({ path: path.join(SHOTS, "dose-seed-1440-" + tenant + ".png") });
      // method chips
      await setup(page, { product: "Seaweed", severity: "Low" });
      await fillArea(page, "2", "acre");
      await page.getByRole("radio", { name: /Drip/i }).click();
      await page.waitForTimeout(300);
      log("seaweed drip 2ac (500 mL x1.25 x2 = 1.25 L)", { q: await qty(page), tank: /Mix in each/.test(await resultText(page)) });
    }

    if (only === "all" || only === "stage") {
      await setup(page, { product: "AphidAway", severity: "Low" });
      log("needs-choice card shown before picks", await page.locator('[data-testid="dose-needs-choice"]').count());
      log("step 3 still open (stage chips visible)", await page.getByRole("radio", { name: /^Vegetative$/ }).isVisible());
      await page.screenshot({ path: path.join(SHOTS, "dose-needs-choice-1440-" + tenant + ".png") });
      await page.getByRole("radio", { name: /^Vegetative$/ }).click();
      await page.getByRole("radio", { name: /^Aphids/ }).click();
      await fillArea(page, "4", "acre");
      log("aphid veg/aphids 4ac (expect 500 mL: 100 x1.25 x1 x1 x1 x4)", await qty(page));
      await page.screenshot({ path: path.join(SHOTS, "dose-stage-1440-" + tenant + ".png") });
      await openStep(page, 3);
      await page.getByRole("radio", { name: /^Flowering$/ }).click();
      await page.getByRole("radio", { name: /^Whitefly/ }).click();
      await page.getByRole("radio", { name: /^Severe/i }).click();
      await page.waitForTimeout(400);
      const t = await resultText(page);
      log("flowering/whitefly/severe capped (expect 600 mL, label maximum)", { q: await qty(page), cap: /label maximum/i.test(t) });
    }
    if (only === "all" || only === "mix") {
      await setup(page, { product: "BlightBlock", severity: "Low" });
      await openStep(page, 3);
      await page.getByRole("radio", { name: /^Early blight/ }).click();
      await fillArea(page, "2", "acre");
      log("blight early 2ac", await qty(page));
      const mixBtn = page.getByRole("button", { name: /MildewMaster/ });
      log("mix chip present", await mixBtn.count());
      await mixBtn.first().click();
      await page.waitForTimeout(400);
      const t = await resultText(page);
      log("mix block", { conflict: /should not be mixed/i.test(t), disclaimer: /not a guarantee/i.test(t), compatibleClaim: /(are|is) compatible|safe to mix/i.test(t) });
      const addBtn = page.getByRole("button", { name: /to cart/i }).first();
      log("add disabled on conflict", await addBtn.isDisabled());
      await page.screenshot({ path: path.join(SHOTS, `dose-mix-conflict-1440-${tenant}.png`), fullPage: false });
      // restricted
      await setup(page, { product: "WeedClear", severity: "Low" });
      await fillArea(page, "1", "acre");
      const addR = page.getByRole("button", { name: /to cart/i }).first();
      log("restricted notice", await page.locator('[data-testid="dose-licence"]').count());
      log("restricted add disabled before ack", await addR.isDisabled());
      await page.getByLabel(/allowed to buy and use/i).check();
      log("restricted add enabled after ack", !(await addR.isDisabled()));
      log("restricted qty (0.6 L x1.25 = 0.75 L)", await qty(page));
      await addR.click();
      await page.waitForTimeout(2500);
      log("added state", (await addR.innerText()).replace(/\s+/g, " "));
    }
    await browser.close();
  });
  fs.writeFileSync(path.join(__dirname, "_d_live_out.json"), JSON.stringify(out, null, 1));
})();

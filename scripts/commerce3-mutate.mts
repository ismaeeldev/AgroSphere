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

  // ---- Discounts
  await step("discount create", async () => {
    await page.goto(base + "/dashboard/discounts", { waitUntil: "load", timeout: 240000 }); await settle();
    await page.getByRole("button", { name: "New discount" }).click();
    await page.fill("#discount-code", "c3test15");
    await page.fill("#discount-value", "15");
    await page.waitForTimeout(400);
    log("  preview:", await page.locator("[aria-live=polite]").filter({ hasText: "Example" }).innerText().catch(() => "none"));
    await shot("discount-dialog");
    await page.getByRole("button", { name: "Create discount" }).click();
    await page.getByText("C3TEST15").first().waitFor(); log("  toasts:", await toasts());
  });
  await step("discount edit", async () => {
    await settle(); await rowMenu(/Actions for code C3TEST15/i);
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await page.fill("#discount-value", "20");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByText("20% off").first().waitFor(); log("  toasts:", await toasts());
  });
  await step("discount fixed money", async () => {
    await page.getByRole("button", { name: "New discount" }).click();
    await page.fill("#discount-code", "c3fixed");
    await page.getByRole("radio", { name: "Fixed amount" }).click();
    await page.fill("#discount-value", "4.35");
    await page.fill("#discount-minimum", "50");
    await page.waitForTimeout(400);
    log("  preview:", await page.locator("[aria-live=polite]").filter({ hasText: "Example" }).innerText().catch(() => "none"));
    await page.getByRole("button", { name: "Create discount" }).click();
    await page.getByText("$4.35 off").first().waitFor();
  });
  await step("discount deactivate+delete", async () => {
    await settle(); await rowMenu(/Actions for code C3FIXED/i);
    await page.getByRole("menuitem", { name: "Deactivate" }).click(); await page.waitForTimeout(2500);
    await rowMenu(/Actions for code C3FIXED/i);
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete code" }).click();
    await page.waitForTimeout(3000); await settle();
    log("  C3FIXED rows left:", await page.getByText("C3FIXED").count());
    await rowMenu(/Actions for code C3TEST15/i);
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete code" }).click();
    await page.waitForTimeout(3000); await settle();
    log("  C3TEST15 rows left:", await page.getByText("C3TEST15").count());
  });

  // ---- Categories
  await step("category create/edit/delete", async () => {
    await page.goto(base + "/dashboard/categories", { waitUntil: "load", timeout: 240000 }); await settle();
    await page.getByRole("button", { name: "Add Category" }).click();
    await page.fill("#category-name", "C3 Test Cat");
    await page.getByRole("group", { name: /icon/i }).getByRole("button").first().click();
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

  // ---- Bundles
  await step("bundle create", async () => {
    await page.goto(base + "/dashboard/bundles/new", { waitUntil: "load", timeout: 240000 }); await settle();
    await page.fill("#b-name", "C3 Test Bundle");
    for (let i = 0; i < 2; i++) { await page.getByRole("list", { name: "Matching products" }).getByRole("button").first().click(); await page.waitForTimeout(500); }
    await page.fill("#b-price", "12.34");
    await page.waitForTimeout(500);
    log("  savings:", await page.locator("#b-savings").innerText());
    await shot("bundle-new-filled");
    await page.getByRole("button", { name: "Save bundle" }).click();
    await page.waitForURL(/\/dashboard\/bundles$/, { timeout: 90000 });
    await page.getByText("C3 Test Bundle").first().waitFor(); log("  $12.34 shown:", await page.getByText("$12.34").count());
  });
  await step("bundle edit", async () => {
    await settle(); await rowMenu(/Actions for bundle C3 Test Bundle/);
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await page.waitForURL(/\/edit$/); await settle();
    await page.fill("#b-price", "10.05");
    await page.getByRole("button", { name: "Save bundle" }).click();
    await page.waitForURL(/\/dashboard\/bundles$/, { timeout: 90000 });
    await page.getByText("$10.05").first().waitFor();
  });
  await step("bundle deactivate+delete", async () => {
    await settle(); await rowMenu(/Actions for bundle C3 Test Bundle/);
    await page.getByRole("menuitem", { name: "Deactivate" }).click(); await page.waitForTimeout(3000);
    log("  inactive chip:", await page.getByText("Inactive").count());
    await rowMenu(/Actions for bundle C3 Test Bundle/);
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete bundle" }).click();
    await page.waitForTimeout(3000); await settle();
    log("  bundle rows left:", await page.getByText("C3 Test Bundle").count());
  });

  // ---- Reviews
  await step("reviews moderation", async () => {
    await page.goto(base + "/dashboard/reviews", { waitUntil: "load", timeout: 240000 }); await settle();
    const first = page.getByRole("button", { name: /^Actions for review of/ }).first();
    const label = await first.getAttribute("aria-label"); log("  target:", label);
    await first.click(); await page.getByRole("menuitem", { name: "Hide" }).click();
    await page.waitForTimeout(3000); await settle();
    log("  hidden count text:", await page.getByText(/\d+ hidden/).first().innerText());
    await page.getByRole("button", { name: /^Actions for review of/ }).first().click();
    log("  menu:", await page.getByRole("menuitem").allInnerTexts());
    await page.keyboard.press("Escape");
    await page.goto(base + "/dashboard/reviews?status=hidden", { waitUntil: "load" }); await settle();
    log("  hidden rows:", await page.getByRole("button", { name: /^Actions for review of/ }).count());
    await page.getByRole("button", { name: /^Actions for review of/ }).first().click();
    await page.getByRole("menuitem", { name: "Restore" }).click(); await page.waitForTimeout(3000); await settle();
    log("  hidden rows after restore:", await page.getByRole("button", { name: /^Actions for review of/ }).count());
    await page.goto(base + "/dashboard/reviews", { waitUntil: "load" }); await settle();
    await page.getByRole("button", { name: /^Actions for review of/ }).first().click();
    await page.getByRole("menuitem", { name: "Reply" }).click();
    await page.fill("#review-reply", "Thanks for the feedback (C3 test).");
    await shot("review-reply");
    await page.getByRole("button", { name: "Post reply" }).click(); await page.waitForTimeout(3000); await settle();
    log("  responded chips:", await page.getByText("Responded").count());
    const before = await page.getByText(/\d+ reviews?/).first().innerText();
    await page.getByRole("button", { name: /^Actions for review of/ }).first().click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete review" }).click(); await page.waitForTimeout(3000); await settle();
    log("  count before/after:", before, "/", await page.getByText(/\d+ reviews?/).first().innerText());
  });

  // ---- Subscribers export
  await step("subscribers export", async () => {
    await page.goto(base + "/dashboard/subscribers", { waitUntil: "load", timeout: 240000 }); await settle();
    const dlP = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export CSV/ }).first().click();
    const dl = await dlP; const p = `${out}/subs.csv`; await dl.saveAs(p);
    const lines = readFileSync(p, "utf8").trim().split(/\r?\n/);
    const rows = await page.locator("tbody tr").count();
    log("  csv data rows:", lines.length - 1, "table rows:", rows, "file:", dl.suggestedFilename());
    await page.getByRole("button", { name: "All", exact: true }).click(); await page.waitForTimeout(2500); await settle();
    const dl2P = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export CSV/ }).first().click();
    const dl2 = await dl2P; await dl2.saveAs(p);
    log("  all: csv rows", readFileSync(p, "utf8").trim().split(/\r?\n/).length - 1, "table rows:", await page.locator("tbody tr").count());
  });
} finally { await browser.close(); }

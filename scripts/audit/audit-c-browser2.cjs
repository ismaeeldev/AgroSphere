// DEV-ONLY (audit C): second browser pass (category, stock, order fulfil) on throwaway tenant aucc1.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const base = "http://aucc1.localhost:3300";
const out = "../docs/audit-evidence/C";
const log = (...a) => console.log(...a);
withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(60000);
    const settle = async () => {
      await page.waitForTimeout(1200);
      await page.waitForFunction(() => !document.querySelector("[aria-busy=true], .animate-pulse"), null, { timeout: 60000 }).catch(() => {});
    };
    const shot = (n) => page.screenshot({ path: `${out}/${n}.png`, fullPage: true }).catch(() => {});
    const step = async (name, fn) => {
      try { await fn(); log("OK  ", name); } catch (e) { log("FAIL", name, String(e).split("\n")[0].slice(0, 220)); await shot("fail2-" + name.replace(/\W+/g, "-")); }
    };
    const toasts = async () => (await page.locator("[data-sonner-toast]").allInnerTexts()).map((t) => t.replace(/\n/g, " "));
    await step("login", async () => {
      await page.goto(base + "/dashboard/login", { waitUntil: "load", timeout: 240000 });
      await page.fill("#email", "demo@agrosphere.com");
      await page.fill("#password", "AgroDemo2026!");
      await page.keyboard.press("Enter");
      await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 180000 });
    });
    await step("category create", async () => {
      await page.goto(base + "/dashboard/categories", { waitUntil: "load", timeout: 240000 });
      await settle();
      await page.getByRole("button", { name: "Add Category" }).click();
      await page.fill("#category-name", "AUC Test Cat");
      await page.getByRole("dialog").getByRole("button").filter({ has: page.locator("svg") }).nth(1).click();
      await page.waitForTimeout(800);
      await shot("category-icon-picker");
      log("  picker buttons:", await page.locator("[role=dialog] button, [role=listbox] button, [data-radix-popper-content-wrapper] button").count());
      await page.locator("[data-radix-popper-content-wrapper] button").first().click();
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: "Create category" }).click();
      await page.getByText("AUC Test Cat").first().waitFor();
      await settle();
      await shot("category-created");
    });
    await step("stock adjust", async () => {
      await page.goto(base + "/dashboard/products", { waitUntil: "load", timeout: 240000 });
      await settle();
      await page.getByRole("button", { name: /^Actions for/ }).first().click();
      log("  menu:", await page.getByRole("menuitem").allInnerTexts());
      await shot("product-menu");
      await page.getByRole("menuitem", { name: /restock|stock/i }).first().click();
      await page.waitForTimeout(800);
      await shot("restock-dialog");
      await page.locator("input[type=number], input[inputmode=numeric]").first().fill("77");
      await page.getByRole("button", { name: /save|update|confirm|restock/i }).last().click();
      await page.waitForTimeout(3000);
      log("  toasts:", await toasts());
    });
    await step("order processing", async () => {
      await page.goto(base + "/dashboard/orders", { waitUntil: "load", timeout: 240000 });
      await settle();
      await page.locator("tbody tr").first().click();
      await page.waitForURL(/\/orders\/[^/]+$/, { timeout: 60000 }).catch(() => {});
      await settle();
      await page.getByRole("button", { name: /^Processing$/ }).first().click();
      await page.waitForTimeout(1500);
      await shot("order-confirm");
      const cf = page.getByRole("dialog").getByRole("button").last();
      if (await cf.isVisible().catch(() => false)) await cf.click();
      await page.waitForTimeout(3500);
      log("  toasts:", await toasts());
      await shot("order-processing");
    });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const p of ["", "/orders", "/products", "/finance"]) {
      await step("mobile " + (p || "home"), async () => {
        await page.goto(base + "/dashboard" + p, { waitUntil: "load", timeout: 240000 });
        await settle();
        log("  overflowPx:", await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
        await shot("m" + (p.replace(/\W+/g, "-") || "-home"));
      });
    }
  } finally {
    await browser.close();
  }
}).catch((e) => { console.error(e); process.exit(1); });

// DEV-ONLY (audit C): human-style browser pass on throwaway tenant aucc1 only. Max 2 Chromium via browserlock.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const base = "http://aucc1.localhost:3300";
const out = "../docs/audit-evidence/C";
const log = (...a) => console.log(...a);
withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.setDefaultTimeout(120000);
    const errs = [];
    page.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));
    const settle = async () => {
      await page.waitForTimeout(1200);
      await page.waitForFunction(() => !document.querySelector("[aria-busy=true], .animate-pulse"), null, { timeout: 90000 }).catch(() => {});
    };
    const shot = (n) => page.screenshot({ path: `${out}/${n}.png`, fullPage: true }).catch(() => {});
    const step = async (name, fn) => {
      try { await fn(); log("OK  ", name); } catch (e) { log("FAIL", name, String(e).split("\n")[0].slice(0, 220)); await shot("fail-" + name.replace(/\W+/g, "-")); }
    };
    const toasts = async () => (await page.locator("[data-sonner-toast]").allInnerTexts()).map((t) => t.replace(/\n/g, " "));
    await step("login via UI", async () => {
      await page.goto(base + "/dashboard/login", { waitUntil: "load", timeout: 240000 });
      await page.fill("#email", "demo@agrosphere.com");
      await page.fill("#password", "AgroDemo2026!");
      await page.keyboard.press("Enter");
      await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 180000 });
      await settle();
      await shot("home-desktop");
    });
    await step("setup checklist", async () => {
      await page.goto(base + "/dashboard/setup", { waitUntil: "load", timeout: 240000 });
      await settle();
      await shot("setup");
      log("  text:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300));
    });
    await step("category create/edit/delete", async () => {
      await page.goto(base + "/dashboard/categories", { waitUntil: "load", timeout: 240000 });
      await settle();
      await page.getByRole("button", { name: "Add Category" }).click();
      await page.fill("#category-name", "AUC Test Cat");
      await page.getByRole("group", { name: /icon/i }).getByRole("button").first().click();
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: "Create category" }).click();
      await page.getByText("AUC Test Cat").first().waitFor();
      await settle();
      await page.getByRole("button", { name: /Actions for AUC Test Cat/ }).first().click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      await page.fill("#category-name", "AUC Test Cat B");
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: "Save changes" }).click();
      await page.getByText("AUC Test Cat B").first().waitFor();
      await settle();
      await page.getByRole("button", { name: /Actions for AUC Test Cat B/ }).first().click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page.getByRole("button", { name: "Delete", exact: true }).last().click();
      await page.waitForTimeout(3000);
      await settle();
      log("  rows left:", await page.getByText("AUC Test Cat B").count());
      await shot("categories");
    });
    await step("bundle create", async () => {
      await page.goto(base + "/dashboard/bundles/new", { waitUntil: "load", timeout: 240000 });
      await settle();
      await page.fill("#b-name", "AUC Test Bundle");
      for (let i = 0; i < 2; i++) { await page.getByRole("list", { name: "Matching products" }).getByRole("button").first().click(); await page.waitForTimeout(500); }
      await page.fill("#b-price", "12.34");
      await page.waitForTimeout(500);
      log("  savings:", await page.locator("#b-savings").innerText());
      await page.getByRole("button", { name: "Save bundle" }).click();
      await page.waitForURL(/\/dashboard\/bundles$/, { timeout: 90000 });
      await page.getByText("AUC Test Bundle").first().waitFor();
      await shot("bundles");
    });
    await step("stock adjust UI", async () => {
      await page.goto(base + "/dashboard/products", { waitUntil: "load", timeout: 240000 });
      await settle();
      await shot("products");
      log("  stock-ish buttons:", (await page.getByRole("button", { name: /stock/i }).allInnerTexts()).slice(0, 4));
      const b = page.getByRole("button", { name: /restock|adjust stock|update stock|stock/i }).first();
      await b.click();
      await page.waitForTimeout(800);
      await shot("restock-dialog");
      await page.locator("input[type=number]").first().fill("77");
      await page.getByRole("button", { name: /save|update|confirm/i }).last().click();
      await page.waitForTimeout(3000);
      log("  toasts:", await toasts());
    });
    await step("order fulfil", async () => {
      await page.goto(base + "/dashboard/orders", { waitUntil: "load", timeout: 240000 });
      await settle();
      await shot("orders");
      await page.locator("tbody tr").first().click();
      await page.waitForURL(/\/orders\/[^/]+$/, { timeout: 60000 }).catch(() => {});
      await settle();
      await shot("order-detail");
      log("  actions:", (await page.getByRole("button").allInnerTexts()).filter((t) => /process|ship|deliver|cancel|refund/i.test(t)));
      await page.getByRole("button", { name: /Mark as processing|Start processing|Mark as shipped|Mark as delivered/i }).first().click();
      await page.waitForTimeout(1500);
      await shot("order-confirm");
      const c = page.getByRole("button", { name: /confirm|yes|continue/i }).last();
      if (await c.isVisible().catch(() => false)) await c.click();
      await page.waitForTimeout(3500);
      log("  toasts:", await toasts());
    });
    await step("review hide + reply", async () => {
      await page.goto(base + "/dashboard/reviews", { waitUntil: "load", timeout: 240000 });
      await settle();
      await page.getByRole("button", { name: /^Actions for review of/ }).first().click();
      await page.getByRole("menuitem", { name: "Hide" }).click();
      await page.waitForTimeout(3000);
      await page.getByRole("button", { name: /^Actions for review of/ }).first().click();
      await page.getByRole("menuitem", { name: "Reply" }).click();
      await page.fill("#review-reply", "Thanks (audit C).");
      await page.getByRole("button", { name: "Post reply" }).click();
      await page.waitForTimeout(3000);
      await shot("reviews");
    });
    const pages = ["", "/finance", "/customers", "/subscribers", "/support", "/agents", "/case-studies", "/settings/branding", "/theme", "/calculator-config", "/analytics", "/audit", "/staff", "/billing", "/account", "/ai/documents", "/products/import"];
    for (const p of pages) {
      await step("desktop " + (p || "home"), async () => {
        await page.goto(base + "/dashboard" + p, { waitUntil: "load", timeout: 240000 });
        await settle();
        await shot("d" + (p.replace(/\W+/g, "-") || "-home"));
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const p of ["", "/orders", "/products", "/finance", "/staff", "/settings/branding", "/audit"]) {
      await step("mobile " + (p || "home"), async () => {
        await page.goto(base + "/dashboard" + p, { waitUntil: "load", timeout: 240000 });
        await settle();
        log("  overflowPx:", await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
        await shot("m" + (p.replace(/\W+/g, "-") || "-home"));
      });
    }
    log("pageerrors:", JSON.stringify(errs.slice(0, 5)));
  } finally {
    await browser.close();
  }
}).catch((e) => { console.error(e); process.exit(1); });

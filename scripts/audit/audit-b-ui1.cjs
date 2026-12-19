// Audit B UI pass 1 (Playwright, prod build, throwaway tenant cmrc3). node scripts/audit/audit-b-ui1.cjs
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const path = require("path");
const OUT = path.join(__dirname, "..", "..", "..", "docs", "audit-evidence", "B");
const B = "http://cmrc3.localhost:3300";
const log = (...a) => console.log(...a);
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  let dialogs = 0; p.on("dialog", (d) => { dialogs++; log("DIALOG", d.message()); d.dismiss(); });
  const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 150)));
  // J-200 browse + search + XSS
  await p.goto(`${B}/products`, { waitUntil: "load" });
  log("products title", await p.title(), "cards", await p.locator("h3").count());
  await p.screenshot({ path: path.join(OUT, "J200-products-desktop.png") });
  const xss = `<img src=x onerror=alert(1)><script>alert(2)</script>`;
  await p.goto(`${B}/products?q=${encodeURIComponent(xss)}`, { waitUntil: "load" });
  await p.waitForTimeout(1500);
  log("XSS search: dialogs", dialogs, "injected img", await p.locator("img[src='x']").count(), "scripts-in-body", await p.locator("main script").count());
  await p.screenshot({ path: path.join(OUT, "J200-search-xss.png") });
  await p.goto(`${B}/products?q=neem&sort=price_asc`, { waitUntil: "load" });
  log("neem results", (await p.getByTestId("catalog-result-count").innerText().catch(() => "?")).split("\n")[0]);
  // product detail
  await p.goto(`${B}/products`, { waitUntil: "load" });
  const href = await p.locator("a[href^='/products/']").first().getAttribute("href");
  log("first product", href);
  await p.goto(`${B}${href}`, { waitUntil: "load" });
  await p.screenshot({ path: path.join(OUT, "J202-product-desktop.png") });
  log("add button", await p.getByRole("button", { name: /add to cart/i }).count());
  // foreign/malformed ids
  for (const id of ["nonexistent", "%00", "../../etc/passwd"]) { const r = await p.goto(`${B}/products/${id}`, { waitUntil: "load" }); log("detail", id, r.status()); }
  // guest add to cart
  await p.goto(`${B}${href}`, { waitUntil: "load" });
  await p.getByRole("button", { name: /add to cart/i }).first().click();
  await p.waitForTimeout(4000);
  await p.goto(`${B}/cart`, { waitUntil: "load" });
  await p.screenshot({ path: path.join(OUT, "J210-cart-guest.png") });
  log("cart text", (await p.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 400));
  // guest -> checkout redirect
  const r = await p.goto(`${B}/checkout`, { waitUntil: "load" });
  log("guest checkout url", p.url());
  // login with returnTo and open-redirect attempt
  await p.goto(`${B}/login?returnTo=https://evil.example`, { waitUntil: "load" });
  await p.getByLabel(/email/i).first().fill("auditb1@example.test");
  await p.locator("input[type=password]").first().fill("AgroDemo2026!");
  await p.getByRole("button", { name: /log ?in|sign ?in/i }).first().click();
  await p.waitForTimeout(8000);
  log("after login url (open redirect must not leave host)", p.url());
  // mobile
  const m = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const mp = await m.newPage(); mp.setDefaultTimeout(120000);
  await mp.goto(`${B}/products`, { waitUntil: "load" });
  await mp.screenshot({ path: path.join(OUT, "J200-products-390.png") });
  log("mobile horizontal overflow", await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth));
  log("page errors", JSON.stringify(errs), "dialogs", dialogs);
  await b.close();
}); })().catch((e) => { console.error("FAIL", e); process.exit(1); });

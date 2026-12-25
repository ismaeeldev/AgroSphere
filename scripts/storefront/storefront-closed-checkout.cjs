// Live proof that a closed store refuses checkout. Throwaway sf* tenants ONLY (a customer account is created on it; purge removes it with the tenant).
//   1. npx tsx --env-file=.env.local scripts/storefront/storefront-c-fixture.mts close sflite   (wait ~70 s for the 60 s caches, request twice)
//   2. node scripts/storefront/storefront-closed-checkout.cjs http://sflite.localhost:3300
//   3. npx tsx --env-file=.env.local scripts/storefront/storefront-c-fixture.mts clear sflite
// Signs up, adds a product, POSTs create-session with a valid address + Idempotency-Key and prints the status/error code.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const BASE = process.argv[2];
if (!/\/\/sf[a-z0-9]+\./.test(BASE)) throw new Error("refusing: only sf* throwaway tenants");
(async () => {
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    const email = `closed${Date.now()}@example.invalid`;
    await page.goto(BASE + "/signup", { waitUntil: "load", timeout: 60000 });
    await page.fill("#name", "Closed Test");
    await page.fill("#email", email);
    await page.fill("#password", "Test-pass-12345!");
    await page.check("#terms");
    await page.locator('form button[type="submit"]').click();
    await page.waitForTimeout(6000);
    const afterSignup = page.url();
    await page.goto(BASE + "/products", { waitUntil: "load", timeout: 60000 });
    await page.locator('button[aria-label^="Add "][aria-label$=" to cart"]').first().click();
    for (let i = 0; i < 30; i++) { await page.waitForTimeout(500); if (/[1-9]/.test(await page.locator('button[aria-label^="Cart"]').locator("visible=true").first().innerText().catch(() => ""))) break; }
    const res = await page.evaluate(async () => {
      const r = await fetch("/api/storefront/checkout/create-session", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ shippingAddress: { fullName: "Closed Test", phone: "+254700000111", line1: "1 Test Farm Road", city: "Nairobi", country: "Kenya" } }),
      });
      return { status: r.status, body: (await r.text()).slice(0, 300) };
    });
    console.log(JSON.stringify({ afterSignup, ...res }));
    await page.goto(BASE + "/checkout", { waitUntil: "load" }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.screenshot({ path: require("path").join(__dirname, "..", "..", "..", "docs", "storefront-shots", "live-closed-checkout-sflite.png") });
    await browser.close();
  });
})();

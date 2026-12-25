// Agent A: verified-buyer review walk on a THROWAWAY tenant (sflite). Logs in as the seeded demo customer "farmer" who has a delivered order
// containing CalMag Fruit Set (DEMO-FRT-102, unreviewed), posts a review through the UI. Cleanup is done by sfa-review-cleanup.mts.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const B = process.argv[2];
(async () => {
  await withBrowserLock(async () => {
    const b = await chromium.launch();
    const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await p.goto(B + "/login", { waitUntil: "load" });
    await p.locator("#email").fill("farmer@agrosphere.com");
    await p.locator("#password").fill("AgroDemo2026!");
    await p.locator("#password").press("Enter");
    await p.waitForTimeout(6000);
    console.log("after login url", p.url());
    await p.goto(B + "/products?q=CalMag", { waitUntil: "load" });
    const href = await p.locator('a[href^="/products/"]').first().getAttribute("href");
    await p.goto(B + href, { waitUntil: "load" });
    await p.waitForTimeout(1500);
    console.log("review form present", await p.getByRole("form", { name: "Write a review" }).count());
    await p.getByRole("radio", { name: "4 stars" }).click();
    await p.getByLabel("Your review").fill("Worked well on my tomatoes, fruit set improved after two sprays.");
    await p.screenshot({ path: "../docs/storefront-shots/review-form-sflite.png", fullPage: false });
    await p.getByRole("button", { name: "Post review" }).click();
    await p.waitForTimeout(4000);
    console.log("toast", JSON.stringify(await p.locator("[data-sonner-toast]").allInnerTexts()));
    console.log("reviews list", JSON.stringify((await p.locator("#reviews-heading").locator("xpath=ancestor::section").innerText()).replace(/\n/g, " | ").slice(0, 400)));
    console.log("rating in buy box", JSON.stringify(await p.locator("a[href='#reviews-heading']").innerText().catch(() => "none")));
    console.log("form after", await p.getByRole("form", { name: "Write a review" }).count());
    await p.screenshot({ path: "../docs/storefront-shots/review-posted-sflite.png", fullPage: true });
    // duplicate attempt via API must be refused
    const dup = await p.evaluate(async (id) => (await fetch(`/api/storefront/products/${id}/reviews`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rating: 5, body: "second review attempt text" }) })).status, href.split("/").pop());
    console.log("duplicate review status", dup);
    await b.close();
  });
})();

const { chromium } = require("playwright"); const { withBrowserLock } = require("../dev/browserlock.cjs"); const fs = require("fs");
const B = process.argv[2]; const phase = process.argv[3]; const s = JSON.parse(fs.readFileSync("scripts/.sfa-sflite-state.json", "utf8"));
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  if (phase === "pdp") {
    await p.goto(`${B}/products/${s[0].id}`, { waitUntil: "load" });
    console.log("doc link", await p.getByTestId("pdp-documents").count(), await p.getByTestId("pdp-documents").locator("a").getAttribute("href").catch(() => null));
    console.log("credential notice", await p.getByTestId("pdp-credential-notice").innerText().catch(() => "MISSING"));
    console.log("specs", (await p.getByTestId("pdp-specs").innerText().catch(() => "MISSING")).replace(/\n/g, " | "));
    await p.screenshot({ path: "../docs/storefront-shots/pdp-label-credential-sflite.png", fullPage: true });
  } else {
    await p.goto(`${B}/products`, { waitUntil: "load" });
    const items = [s[0], s[1]].map((x) => ({ id: x.id, name: x.id, priceLabel: "$1.00 (stale)", category: "x", stock: 9, restricted: false, rating: "5.0" }));
    await p.evaluate((v) => localStorage.setItem("sf.compare.v1", JSON.stringify(v)), items); await p.reload({ waitUntil: "load" });
    await p.getByRole("button", { name: "Compare", exact: true }).last().click(); await p.waitForTimeout(3000);
    console.log("dialog", (await p.locator("dialog").innerText()).replace(/\n/g, " | ").slice(0, 600));
    await p.screenshot({ path: "../docs/storefront-shots/compare-unavailable-sflite.png" });
  }
  await b.close(); }); })();

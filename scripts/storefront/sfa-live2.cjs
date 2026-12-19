const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const B = process.argv[2];
(async () => { await withBrowserLock(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const count = async (q) => { await p.goto(`${B}/products?q=${encodeURIComponent(q)}`, { waitUntil: "load" }); return { q, total: (await p.getByTestId("catalog-result-count").innerText()).split("\n")[0], fuzzy: await p.getByTestId("fuzzy-note").count() }; };
  for (const q of ["oil neem", "DEMO-FUN-101", "herbicides", "fungiced", "zzzqqq"]) console.log("search", JSON.stringify(await count(q)));
  await p.goto(`${B}/products`, { waitUntil: "load" });
  const cards = await p.locator("h3").count(); const rated = await p.locator("text=Rated").count();
  console.log("cards", cards, "ratedBadges", rated);
  await p.getByRole("button", { name: /^Compare/ }).nth(0).click(); await p.getByRole("button", { name: /^Compare/ }).nth(1).click();
  await p.getByRole("button", { name: "Compare", exact: true }).last().click(); await p.waitForTimeout(2500);
  console.log("compare rows", JSON.stringify(await p.locator("dialog tbody tr").allInnerTexts()));
  await b.close(); }); })();

import { chromium } from "playwright";
const E = process.argv[2];
const out = process.env.TEMP + "/qcui"; (await import("node:fs")).mkdirSync(out, { recursive: true });
const b = await chromium.launch();
for (const sub of (process.env.SUBS ?? "qcia,qcib").split(",")) for (const scheme of (process.env.SCHEMES ?? "light,dark").split(",") as ("light" | "dark")[]) for (const [w, h] of [[1280, 800], [390, 844]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme });
  const p = await c.newPage(); p.setDefaultTimeout(120000);
  const tag = `${sub}-${scheme}-${w}`;
  await p.goto(`http://${sub}.localhost:3000/signup`, { waitUntil: "load", timeout: 240000 });
  await p.waitForSelector("#name");
  const focused = await p.evaluate(() => document.activeElement?.id);
  const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  // empty keyboard submit
  await p.keyboard.press("Enter");
  await p.waitForTimeout(1500);
  const errs = await p.locator("[role=alert], .text-destructive, [id$=-error]").allInnerTexts();
  await p.screenshot({ path: `${out}/${tag}-errors.png` });
  // dup email, keyboard submit
  await p.fill("#name", "Mallory"); await p.fill("#email", E); await p.fill("#password", "Mallory-pass-9"); await p.check("#terms");
  await p.focus("#password"); await p.keyboard.press("Enter");
  await p.getByText("Check your inbox").waitFor({ timeout: 120000 });
  const msg = (await p.locator("main, body").last().innerText()).replace(/\s+/g, " ");
  await p.screenshot({ path: `${out}/${tag}-done.png` });
  console.log(tag, JSON.stringify({ focused, bg, overflow, errs: errs.map((e) => e.slice(0, 60)), msg: msg.slice(msg.indexOf("Check your inbox"), msg.indexOf("Check your inbox") + 330) }));
  await c.close();
}
await b.close();

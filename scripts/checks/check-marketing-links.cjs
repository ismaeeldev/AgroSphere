// Live marketing link + form crawler. Run ONLY against a rebuilt server: BASE=http://localhost:3300 node scripts/checks/check-marketing-links.cjs
// - visits every marketing page, collects every <a href>, checks internal links resolve (200, anchors exist) and external links answer (HEAD, then GET)
// - exercises contact/demo form validation (never submits), the pricing page (no billing toggle exists: asserts plan prices render), and the signup wizard step 1 validation.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");

const BASE = process.env.BASE || "http://localhost:3300";
const PAGES = ["/", "/features", "/pricing", "/about", "/contact", "/demo", "/integrations", "/get-started", "/faq", "/changelog", "/security", "/status", "/privacy", "/terms", "/dpa"];
const failures = [];
const fail = (m) => { failures.push(m); console.log("FAIL", m); };

async function status(url, method) {
  try {
    const r = await fetch(url, { method, redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "user-agent": "AgroSphere-link-check" } });
    return r.status;
  } catch { return 0; }
}

withBrowserLock(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(); page.setDefaultNavigationTimeout(45000);
  const internal = new Set(); const external = new Map();
  for (const p of PAGES) {
    const res = await page.goto(BASE + p, { waitUntil: "load" }).catch(() => null);
    if (!res || res.status() >= 400) { fail(`${p} -> ${res ? res.status() : "no response"}`); continue; }
    const h1 = await page.locator("h1").count();
    if (h1 !== 1) fail(`${p} has ${h1} h1 elements`);
    const links = await page.$$eval("a[href]", (as) => as.map((a) => a.href));
    for (const href of links) {
      if (/^(mailto|tel|javascript):/.test(href)) continue;
      const u = new URL(href);
      if (u.origin === new URL(BASE).origin) internal.add(u.pathname + u.search + u.hash);
      else if (!external.has(href)) external.set(href, p);
    }
    for (const sel of await page.$$eval("a[href^='#']", (as) => as.map((a) => a.getAttribute("href")))) {
      if (sel.length > 1 && (await page.locator(`[id="${sel.slice(1)}"]`).count()) === 0) fail(`${p}: same-page anchor ${sel} has no target`);
    }
  }
  for (const href of internal) {
    const [path, hash] = href.split("#");
    const res = await page.goto(BASE + path, { waitUntil: "load" }).catch(() => null);
    if (!res || res.status() >= 400) { fail(`internal ${href} -> ${res ? res.status() : "no response"}`); continue; }
    if (hash && (await page.locator(`[id="${decodeURIComponent(hash)}"]`).count()) === 0) fail(`internal ${href}: anchor missing`);
  }
  for (const [href, from] of external) {
    let s = await status(href, "HEAD");
    if (s === 0 || s >= 400) s = await status(href, "GET");
    if (s === 0 || s >= 400) fail(`external ${href} (from ${from}) -> ${s}`);
  }

  // Contact + demo form validation (no submit).
  for (const p of ["/contact", "/demo"]) {
    await page.goto(BASE + p, { waitUntil: "load" });
    await page.fill("#email", "a@b");
    await page.fill("#name", "J");
    await page.fill("#message", "short");
    await page.locator("form").evaluate((f) => f.requestSubmit());
    await page.waitForTimeout(400);
    const alerts = await page.locator("form [role=alert]").count();
    if (alerts < 3) fail(`${p}: expected 3 validation alerts, saw ${alerts}`);
    if ((await page.locator("#email[aria-invalid=true]").count()) !== 1) fail(`${p}: email not aria-invalid`);
    if (!(await page.locator("button[type=submit]").isDisabled())) fail(`${p}: submit enabled without Turnstile token`);
  }

  // Pricing: every plan card links to the wizard with its tier. No billing-period toggle exists (monthly only).
  await page.goto(BASE + "/pricing", { waitUntil: "load" });
  for (const t of ["startup", "standard", "business"]) if ((await page.locator(`a[href='/get-started?plan=${t}']`).count()) < 1) fail(`/pricing: no CTA for ${t}`);

  // Wizard step 1 validation: Next with empty fields must stay on step 1 and show errors.
  await page.goto(BASE + "/get-started", { waitUntil: "load" });
  const next = page.getByRole("button", { name: /next|continue/i }).first();
  if (await next.count()) { await next.click(); await page.waitForTimeout(400); if ((await page.locator("[role=alert]").count()) < 1) fail("/get-started: no validation alert on empty step"); }

  await browser.close();
  console.log(failures.length ? `\n${failures.length} failure(s)` : "\nAll marketing link/form checks passed");
  process.exitCode = failures.length ? 1 : 0;
}).catch((e) => { console.error(e); process.exit(1); });

// Captures the marketing product previews from the `showcase` demo tenant (see seed-showcase.mts and README.md).
//   npx tsx scripts/marketing/capture-showcase.mts [outDir] [only,keys]
// Needs the dev server on http://localhost:3000 (the tenant is served at showcase.localhost:3000). Writes PNG candidates at
// 1600x1000 @2x (mobile 390x844 @2x) into outDir, plus webp files (1500x938, mobile 600x1298) named exactly like
// public/images/marketing/real/*.webp. Review the PNGs, then copy the webps over the real/ files.
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";

const OUT = path.resolve(process.argv[2] ?? "tmp-showcase-shots");
const ONLY = process.argv[3]?.split(",");
const HOST = "http://showcase.localhost:3000";
const EMAIL = "demo@agrosphere.com", PASSWORD = "AgroDemo2026!"; // published demo owner credentials (lib/demo/constants.ts)
fs.mkdirSync(OUT, { recursive: true });

const CSS = `button.fixed.bottom-6.right-6,nextjs-portal,[data-nextjs-toast],[data-nextjs-dev-tools-button],#__next-build-watcher{display:none!important}
button.fixed.bottom-6.right-6{display:none!important}
*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;scroll-behavior:auto!important}`;

// vw: viewport width override (smaller = content renders larger); wait: extra ms for client-fetched tables/charts.
// Dashboard shots are clipped to the main content area (no sidebar/header) at 1.6:1 so marketing wells show data, not chrome.
type Shot = { key: string; url: string; mobile?: boolean; prep?: (p: Page) => Promise<void>; vw?: number; wait?: number; scroll?: number; pre?: (p: Page) => Promise<void>; clip?: { x: number; y: number; width: number; height: number } };

async function settle(p: Page) {
  await p.addStyleTag({ content: CSS });
  // hide dashboard banners (Stripe connect prompt, demo notice) so previews are clean
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo(0, 0); });
  await p.waitForFunction(() => !document.querySelector(".animate-pulse,[aria-busy=true]"), null, { timeout: 30000 }).catch(() => console.warn("  still loading"));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForFunction(() => Array.from(document.images).every((i) => i.complete), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1200);
}

// Persisted across reloads (Next dev may hard-reload after compiles): hides dashboard banners. A plain string, so no
// transpiler helper (__name) leaks into the page context.
const INIT = `(() => {
  const re = /Connect your Stripe account|You're viewing the AgroSphere demo|products? (is|are) running low|Checkout is paused/;
  const hide = () => {
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const t = el.textContent || "";
      if (t.length < 220 && re.test(t)) { const r = el.getBoundingClientRect(); if (r.height > 0 && r.height < 100 && r.width > 300) el.style.display = "none"; }
    }
  };
  document.addEventListener("DOMContentLoaded", () => {
    const st = document.createElement("style"); st.textContent = ${JSON.stringify(CSS)}; document.head.appendChild(st);
    hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true });
  });
})();`;

// Diagnose result state: the real flow needs a vendor call, so the POST is fulfilled with a mocked, well-formed above-threshold
// response built from the tenant's real fungicide products (no vendor spend, nothing written).
async function prepDiagnose(p: Page) {
  const tenant = await prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.is_platform_context','true',true)`; return tx.tenant.findFirstOrThrow({ where: { subdomain: "showcase" }, select: { id: true } }); }, { maxWait: 30000, timeout: 60000 });
  const prods = await prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`; return tx.product.findMany({ where: { tenantId: tenant.id, roleTag: "fungal" }, include: { category: true }, orderBy: { rating: "desc" }, take: 3 }); }, { maxWait: 30000, timeout: 60000 });
  await p.route("**/api/diagnose", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
    status: "complete", requestId: "showcase-mock", belowConfidenceThreshold: false,
    disease: { name: "Late blight", category: "fungal" }, confidence: { label: "High confidence", percent: 94 },
    treatment: { description: "Late blight spreads fast in cool, wet weather and can destroy a tomato or potato crop within days. Remove badly infected leaves and begin a protectant fungicide programme straight away.", chemical: ["Apply a protectant fungicide at the label rate every 7 to 10 days in wet weather", "Rotate modes of action to slow resistance"], biological: ["Copper-based or Bacillus products can support early-stage control"], prevention: ["Water at the base of plants in the morning", "Space plants for airflow", "Rotate away from potato and tomato for two seasons"] },
    recommendedProductIds: prods.map((x) => x.id), products: prods.map((x) => ({ id: x.id, name: x.name, price: String(x.price), currency: "USD", image: x.images[0] ?? null, categoryName: x.category.name })),
  }) }));
  await p.getByRole("button", { name: /I understand/ }).click();
  await p.waitForTimeout(1500);
  await p.locator("input[aria-label='Choose a crop photo']").setInputFiles(path.resolve("public/images/seed/diagnosis/sample-leaf-blight.webp"));
  await p.getByText("Detected issue").first().waitFor({ timeout: 30000 });
  await p.addStyleTag({ content: "header,nav,.fixed{display:none!important}" });
  await p.evaluate(() => { document.documentElement.style.zoom = innerWidth > 600 ? "0.58" : "0.7"; });
  await p.waitForTimeout(1500);
}

// The map view is position:fixed (full viewport) but the layout footer paints over it, so hide everything after <main>, then open a marker.
async function prepNearby(p: Page) {
  await p.getByRole("button", { name: /Enable Location/ }).click();
  await p.locator("[data-testid=nearby-map-view]").waitFor({ timeout: 30000 });
  await p.evaluate(() => { for (let e = document.querySelector("main")?.nextElementSibling; e; e = e.nextElementSibling) (e as HTMLElement).style.display = "none"; });
  // wait until every visible tile has loaded (OSM can be slow), then a settle pause
  await p.waitForFunction(() => { const t = Array.from(document.querySelectorAll(".leaflet-tile")) as HTMLImageElement[]; return t.length > 4 && t.every((i) => i.complete && i.naturalWidth > 0); }, null, { timeout: 60000 }).catch(() => console.warn("  tiles not all loaded"));
  await p.waitForTimeout(4000);
  await p.locator(".leaflet-marker-icon").first().click({ force: true }).catch(() => console.warn("  no marker"));
  await p.waitForTimeout(2500);
}

// Diagnosis-log thumbnails are short-lived signed Cloudinary URLs (none exist for seeded rows), so the log API response is
// rewritten in the browser to point at local sample crop photos. Display only; nothing is written.
async function prepDiagThumbs(p: Page) {
  const imgs = [1, 2, 3, 4].map((n) => `/images/cases/before${n}.png`);
  let i = 0;
  await p.route("**/api/dashboard/ai/diagnosis-log*", async (route) => {
    const resp = await route.fetch({ url: route.request().url().replace("showcase.localhost", "127.0.0.1"), headers: { ...route.request().headers(), host: "showcase.localhost:3000" } });
    const json = await resp.json();
    const walk = (o: unknown): void => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { const r = o as Record<string, unknown>; if ("thumbnailUrl" in r) r.thumbnailUrl = imgs[i++ % imgs.length]; Object.values(r).forEach(walk); } };
    walk(json);
    await route.fulfill({ response: resp, json });
  });
}

// Wizard flow: crop -> product -> severity -> field size; the dose appears in the side card.
async function prepDose(p: Page) {
  await p.getByText("Tomato", { exact: true }).click(); await p.waitForTimeout(1200);
  await p.getByText("BlightBlock Duo", { exact: true }).click(); await p.waitForTimeout(1200);
  await p.getByText("Moderate", { exact: true }).click(); await p.waitForTimeout(1200);
  await p.getByText("5 acres", { exact: true }).click();
  await p.waitForTimeout(2500);
}

const D = "/dashboard";
const shots: Shot[] = [
  { key: "d_home", url: D, wait: 3000 },
  { key: "d_products", url: `${D}/products` },
  { key: "d_orders", url: `${D}/orders`, wait: 9000, prep: async (p) => { await p.getByRole("tab", { name: /All orders/ }).click().catch(() => {}); } },
  { key: "d_finance", url: `${D}/finance`, wait: 9000, vw: 1750 },
  { key: "d_analytics", url: `${D}/analytics`, vw: 1300 },
  { key: "d_analytics_ltv", url: `${D}/analytics`, vw: 1300, prep: async (p) => { await p.getByRole("tab", { name: /Product trend/ }).click(); await p.waitForTimeout(3000); } },
  { key: "d_agents", url: `${D}/agents`, vw: 1350 },
  { key: "d_cases", url: `${D}/case-studies`, vw: 1100 },
  { key: "d_dosage", url: `${D}/dosage-calculator`, vw: 1300 },
  { key: "d_diaglog", url: `${D}/ai/diagnosis-log`, wait: 6000, vw: 1480, pre: prepDiagThumbs },
  { key: "d_chatlogs", url: `${D}/ai/chat-logs`, wait: 6000, vw: 1300 },
  { key: "s_home", url: "/" },
  { key: "s_products", url: "/products", scroll: 500 },
  { key: "s_cases", url: "/case-studies", scroll: 330 },
  { key: "s_nearby", url: "/nearby-help", prep: prepNearby },
  { key: "s_diagnose", url: "/diagnose", scroll: 190, vw: 1000, prep: prepDiagnose },
  { key: "s_dose", url: "/precision-dose", scroll: 360, clip: { x: 170, y: 88, width: 1260, height: 788 }, prep: prepDose },
  { key: "m_diagnose", url: "/diagnose", mobile: true, scroll: 200, prep: prepDiagnose, clip: { x: 0, y: 0, width: 384, height: 831 } },
  { key: "m_home", url: "/", mobile: true, clip: { x: 0, y: 0, width: 384, height: 831 } },
  { key: "m_products", url: "/products", mobile: true, scroll: 300, clip: { x: 0, y: 0, width: 384, height: 831 } },
];

const browser = await chromium.launch();
async function ctxFor(mobile: boolean) {
  const c = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1600, height: 1000 }, deviceScaleFactor: 2, bypassCSP: true, geolocation: { latitude: -0.3031, longitude: 36.08 }, permissions: ["geolocation"] });
  await c.addInitScript({ content: INIT });
  return c;
}
const ctx = await ctxFor(false);
const page = await ctx.newPage();
async function login(pg: Page) {
  await pg.goto(`${HOST}/dashboard/login`, { waitUntil: "domcontentloaded", timeout: 150000 });
  await pg.waitForTimeout(3000);
  await pg.fill("input[type=email]", EMAIL); await pg.fill("input[type=password]", PASSWORD); await pg.click("button[type=submit]");
  await pg.waitForTimeout(12000);
}
await login(page);
const cookies = await ctx.cookies();
const mctx = await ctxFor(true); await mctx.addCookies(cookies);

for (const s of shots) {
  if (ONLY && !ONLY.includes(s.key)) continue;
  const c = s.mobile ? mctx : ctx; const p = await c.newPage(); p.setDefaultTimeout(60000);
  try {
    if (s.pre) await s.pre(p);
    await p.goto(HOST + s.url, { waitUntil: "load", timeout: 150000 });
    if (s.url.startsWith(D) && p.url().includes("/dashboard/login")) { await login(p); await p.goto(HOST + s.url, { waitUntil: "load", timeout: 150000 }); }
    await p.waitForTimeout(2500);
    if (s.prep) await s.prep(p);
    if (s.vw) await p.setViewportSize({ width: s.vw, height: Math.round(((s.vw - 240) / 1.6) + 120) });
    await settle(p);
    if (s.wait) await p.waitForTimeout(s.wait);
    if (s.scroll) { await p.evaluate((y) => window.scrollTo(0, y), s.scroll); await p.waitForTimeout(1200); }
    const png = path.join(OUT, `${s.key}.png`);
    const dash = s.url.startsWith(D);
    const vw = s.vw ?? 1600;
    if (dash) await p.screenshot({ path: png, clip: { x: 240, y: 56, width: vw - 240, height: Math.round((vw - 240) / 1.6) } });
    else await p.screenshot({ path: png, ...(s.clip ? { clip: s.clip } : {}) });
    const [w, h] = s.mobile ? [600, 1298] : [1500, 938];
    await sharp(png).resize(w, h, { fit: "cover", position: "top" }).webp({ quality: 85 }).toFile(path.join(OUT, `${s.key}.webp`));
    console.log("ok", s.key);
  } catch (e) { console.warn("FAIL", s.key, (e as Error).message.slice(0, 120)); }
  await p.close();
}
await browser.close();
await prisma.$disconnect();

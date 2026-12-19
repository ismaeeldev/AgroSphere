// Module 17 STEP 0 (17.17 §3): perf baseline + golden normalised DOM for every storefront route. Re-run ONLY on purpose: goldens are the
// "identical HTML" reference for all of Module 17 and 17.15 verifies they were never regenerated.
//   1. npx tsx --env-file=.env.local scripts/db/provision-demo-tenant.mts --subdomain m17base
//   2. start a server whose ROOT_DOMAIN matches (e.g. ROOT_DOMAIN=localhost:3001 NEXT_DIST_DIR=.next-m17 next start -p 3001)
//   3. BASE_URL=http://localhost:3001 npx tsx --env-file=.env.local scripts/module17/module17-baseline.mts
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fetchRoute, goldenText, slugOf, GOLDEN_SUBDOMAIN } from "../../tests/helpers/module17-golden.mts";

const BASE = process.env.BASE_URL;
if (!BASE) throw new Error("BASE_URL is required, e.g. http://localhost:3001 (the tenant host is m17base.<host>)");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");

const tenant = await prisma.tenant.findUnique({ where: { subdomain: GOLDEN_SUBDOMAIN }, select: { id: true } });
if (!tenant) throw new Error(`tenant ${GOLDEN_SUBDOMAIN} missing: run scripts/db/provision-demo-tenant.mts --subdomain ${GOLDEN_SUBDOMAIN}`);
const T = tenant.id;
const first = async <R extends { id: string }>(q: (tx: any) => Promise<R | null>) => (await withTenantContext(T, q))?.id;
const prod = await withTenantContext(T, (tx) => tx.product.findFirst({ where: { tenantId: T }, orderBy: { id: "asc" }, select: { id: true, name: true } }));
const productId = prod?.id;
const bundleId = await first((tx) => tx.bundle.findFirst({ where: { tenantId: T }, orderBy: { id: "asc" }, select: { id: true } }));
const caseId = await first((tx) => tx.caseStudy.findFirst({ where: { tenantId: T }, orderBy: { id: "asc" }, select: { id: true } }));
const officerId = (await withTenantContext(T, (tx) => tx.officerTenantListing.findFirst({ where: { tenantId: T }, orderBy: { id: "asc" }, select: { id: true } })))?.id;
if (!prod || !productId) throw new Error("no seeded product");

// Enumerated from app/(storefront) page.tsx files. /about = internal our-story. profile/** needs a customer login: excluded (reason in README of the test).
const { productPath } = await import("../../lib/product-slug");
const productRoute = productPath(prod.id, prod.name);
const routes = [
  "/", "/products", productRoute, "/cart", "/about", "/checkout", "/checkout/success",
  "/bundles", ...(bundleId ? [`/bundles/${bundleId}`] : []),
  "/case-studies", ...(caseId ? [`/case-studies/${caseId}`] : []),
  ...(officerId ? [`/field-officers/${officerId}`] : []),
  "/chatbot", "/diagnose", "/nearby-help", "/precision-dose",
  "/login", "/signup", "/forgot-password", "/reset-password", "/verify-email/confirm", "/newsletter/confirm", "/newsletter/unsubscribe",
  "/policies/privacy", "/policies/terms", "/returns", "/__m17-not-found",
];

const outDir = path.resolve(import.meta.dirname, "../../tests/golden/module17");
mkdirSync(outDir, { recursive: true });

// ---- 1. golden DOM ----
for (const r of routes) {
  const f = await fetchRoute(BASE, r);
  writeFileSync(path.join(outDir, `${slugOf(r)}.html`), goldenText(f));
  console.log("golden", String(f.status), r, f.html.length);
}
writeFileSync(path.join(outDir, "_routes.json"), JSON.stringify({ subdomain: GOLDEN_SUBDOMAIN, routes }, null, 2) + "\n");

// ---- 2. perf baseline (1 discarded warm-up + median of 5) ----
if (process.env.SKIP_PERF) { await prisma.$disconnect(); console.log("done (golden only)", routes.length); process.exit(0); }
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!; };
const perfRoutes = ["/", "/products", productRoute, "/cart", "/about"];
const RUNS = 5;
const pages: Record<string, unknown> = {};
for (const r of perfRoutes) {
  await fetchRoute(BASE, r); // discarded warm-up
  const ttfb: number[] = []; const total: number[] = [];
  for (let i = 0; i < RUNS; i++) { const f = await fetchRoute(BASE, r); ttfb.push(f.ttfbMs); total.push(f.totalMs); }
  const rd = (n: number) => Math.round(n * 10) / 10;
  pages[r === productRoute ? "/products/<seed>" : r] = {
    runs: RUNS, ttfbMs: { p50: rd(median(ttfb)), p95: rd(pct(ttfb, 95)), samples: ttfb.map(rd) }, totalMs: { p50: rd(median(total)), p95: rd(pct(total, 95)), samples: total.map(rd) },
  };
  console.log("perf", r, JSON.stringify(pages[r === productRoute ? "/products/<seed>" : r]));
}
const cpus = os.cpus();
writeFileSync(path.join(outDir, "baseline.json"), JSON.stringify({
  generatedAt: new Date().toISOString(), method: "1 discarded warm-up then median of 5 sequential fetches per page; p50 = median, p95 = nearest-rank over the 5 samples; production build, localhost",
  machine: { platform: os.platform(), release: os.release(), arch: os.arch(), cpu: cpus[0]?.model, cores: cpus.length, memGB: Math.round(os.totalmem() / 2 ** 30), node: process.version },
  tenant: GOLDEN_SUBDOMAIN, seedProductId: productId, pages,
}, null, 2) + "\n");
await prisma.$disconnect();
console.log("done", routes.length, "routes");

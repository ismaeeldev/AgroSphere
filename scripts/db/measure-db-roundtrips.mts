// Diagnostic (not part of check:all): counts Neon round trips and wall time per request layer against a THROWAWAY tenant (tag sp1) on the
// real dev database, with the REAL NextAuth session layer (only next/headers is stubbed, same technique as tests/auth-security/guard-require-session-db.test.mts).
// Run: DEBUG_DB_TRACE=1 npx tsx --env-file=.env.local scripts/db/measure-db-roundtrips.mts [out.json]
// Add DB_ROUNDTRIP_OPT=0 to measure with the pool optimisations disabled (the pre-optimisation baseline).
// Refuses to run unless DEBUG_DB_TRACE=1 (and never under NODE_ENV=production). Prints only counts and truncated statement text, never parameters.
import { randomBytes } from "node:crypto";
import { hashSessionToken } from "../../lib/auth/session-token";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

if (process.env.DEBUG_DB_TRACE !== "1" || process.env.NODE_ENV === "production") {
  console.error("Set DEBUG_DB_TRACE=1 (non-production) to run this tool.");
  process.exit(2);
}
const TAG = "sp1";
const sub = `${TAG}${Date.now().toString(36)}`;
const jar: { tenant?: string; tenantId?: string } = {};
const req = createRequire(import.meta.url);
const realHeaders = req("next/headers");
const store = () => ({
  get: (k: string) => (k === "agrosphere.tenant-session-token" && jar.tenant ? { name: k, value: jar.tenant } : undefined),
  getAll: () => (jar.tenant ? [{ name: "agrosphere.tenant-session-token", value: jar.tenant }] : []),
  has: (k: string) => k === "agrosphere.tenant-session-token" && !!jar.tenant,
  set: () => undefined,
  delete: () => undefined,
});
const hdrs = () => new Headers({ cookie: jar.tenant ? `agrosphere.tenant-session-token=${jar.tenant}` : "", host: `${sub}.localhost:3000`, "x-tenant-id": jar.tenantId ?? "", "x-tenant-subdomain": sub, "x-forwarded-host": `${sub}.localhost:3000`, "x-forwarded-proto": "http" });
req.cache[req.resolve("next/headers")]!.exports = { ...realHeaders, cookies: async () => store(), headers: async () => hdrs() };

type Row = { layer: string; roundTrips: number; critical: number; connects: number; wallMs: number };
const rows: Row[] = [];

async function main() {
  const { prisma } = await import("../../lib/prisma");
  const { withTrace } = await import("../../lib/db/trace");
  const { withTenantContext } = await import("../../lib/auth-db");
  const helperPath = "../../tests/helpers/r12i.mts"; // variable specifier: tsc does not resolve it (tests are run by tsx)
  const { createTenant, purgeTenant } = (await import(helperPath)) as { createTenant: (s: string, p: "business", n: string) => Promise<string>; purgeTenant: (id: string) => Promise<void> };
  const { NextRequest } = await import("next/server");
  const tenantId = await createTenant(sub, "business", `${TAG} measure tenant`);
  jar.tenantId = tenantId;
  try {
    const ownerId = (await withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: ["tenant_owner"], name: "Sp1 Owner", email: `owner@${sub}.example.test`, emailVerified: new Date(), mfaEnabled: true, sessionVersion: 1 }, select: { id: true } }))).id;
    await withTenantContext(tenantId, (tx) => tx.category.create({ data: { tenantId, name: "Sp1 Cat" } }));
    const mkTok = () => randomBytes(24).toString("hex");
    const newSession = async () => {
      const raw = mkTok();
      await prisma.session.create({ data: { sessionToken: hashSessionToken(raw), userId: ownerId, expires: new Date(Date.now() + 30 * 86400_000 - 60_000), sessionVersionAtCreation: 1 } });
      jar.tenant = raw;
    };
    await prisma.$queryRaw`SELECT 1`; // warm one connection

    const measure = async (layer: string, fn: () => Promise<unknown>, repeat = 2) => {
      for (let i = 0; i < repeat; i++) {
        await newSession();
        const { scope, wallMs } = await withTrace(layer, async () => {
          try {
            return await fn();
          } catch (e) {
            console.error(`  (${layer}) threw ${(e as { type?: string }).type ?? (e as Error).message}`);
          }
        });
        const deferred = scope.events.filter((e) => e.sql.startsWith("COMMIT(deferred)")).length;
        if (i === repeat - 1) {
          rows.push({ layer, roundTrips: scope.roundTrips, critical: scope.roundTrips - deferred, connects: scope.events.filter((e) => e.kind === "connect" && e.ms > 150).length, wallMs });
          if (process.env.MEASURE_VERBOSE === "1") for (const e of scope.events) console.log(`    +${String(e.at).padStart(5)} ${String(e.ms).padStart(5)}ms ${e.kind} ${e.sql}`);
        }
      }
    };

    const { cachedAuth } = await import("../../lib/auth/tenant-auth");
    const { requireSession } = await import("../../lib/guards/require-session");
    const { guardDashboardRoute } = await import("../../lib/guards");
    const roles = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"] as never;
    await measure("auth() session callback", () => cachedAuth());
    await measure("requireSession (auth + frozen version check)", () => requireSession("tenant"));
    await measure("guardDashboardRoute shell (no plan)", () => guardDashboardRoute(roles, tenantId, undefined, undefined, "GET", "/dashboard"));
    await measure("guardDashboardRoute plan-gated (/dashboard/analytics, standard)", () => guardDashboardRoute(roles, tenantId, "standard", undefined, "GET", "/dashboard/analytics"));
    const { getDashboardThemeCss } = await import("../../lib/theme/dashboard-theme");
    const { getTenantAnnouncements } = await import("../../lib/platform-settings/announcements");
    await measure("layout: tenant brand row + stripe row (2 parallel reads)", () => Promise.all([prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, plan: true, isDemo: true } }), prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeOnboardingComplete: true } })]));
    await measure("layout: dashboard theme css (cache cold/warm)", () => getDashboardThemeCss(tenantId));
    await measure("layout: announcements (streamed)", () => getTenantAnnouncements(tenantId, ownerId, "business"));
    const productsRoute = await import("../../app/api/dashboard/products/route");
    const callGet = async (mod: { GET: (r: unknown, c: unknown) => Promise<Response> }, path: string) => {
      const r = new NextRequest(`http://${sub}.localhost:3000${path}`, { headers: { "x-tenant-id": tenantId, "x-tenant-subdomain": sub } });
      const res = await mod.GET(r, { params: Promise.resolve({}) });
      if (res.status !== 200) console.error(`  ${path} -> ${res.status}`);
      return res;
    };
    await measure("API GET /api/dashboard/products?page=1 (guard + list)", () => callGet(productsRoute as never, "/api/dashboard/products?page=1"));
    for (const extra of (process.env.MEASURE_ROUTES ?? "").split(",").filter(Boolean)) {
      const mod = await import(`../app/api/dashboard/${extra}/route`);
      await measure(`API GET /api/dashboard/${extra}?page=1`, () => callGet(mod as never, `/api/dashboard/${extra}?page=1`));
    }
    await measure("page helper: getTenantTimezone", async () => (await import("../../lib/tenant-timezone")).getTenantTimezone(tenantId));
    await measure("page helper: guardCustomersPage", async () => (await import("../../lib/customers/page-guard")).guardCustomersPage("/dashboard/customers"));
    await measure("page helper: guardCmsPage + readTheme (settings/branding)", async () => { const t = await (await import("../../lib/cms/route-guard")).guardCmsPage(); await (await import("../../lib/cms/theme-service")).readTheme(t); });
    await measure("page helper: currentUserCanManageDashboardTheme", async () => (await import("../../lib/theme/dashboard-theme-route-guard")).currentUserCanManageDashboardTheme());
    await measure("page helper: resolveAnalyticsAccess", async () => (await import("../../lib/analytics/access")).resolveAnalyticsAccess(tenantId));
    await measure("page helper: guardAiPage (ai/documents)", async () => (await import("../../lib/rag/route-guard")).guardAiPage("/dashboard/ai/documents"));
    await measure("page helper: getSetupCompletionSignals (home)", async () => (await import("../../lib/setup-checklist")).getSetupCompletionSignals(tenantId));
    const pageFns = (globalThis as { __measurePages?: Record<string, () => Promise<unknown>> }).__measurePages;
    if (pageFns) for (const [k, f] of Object.entries(pageFns)) await measure(k, f);
  } finally {
    await purgeTenant(tenantId).catch((e) => console.error("purge failed", (e as Error).message));
    await prisma.$disconnect();
  }
  console.log("\nlayer | round trips (total) | critical path | slow connects | wall ms");
  for (const r of rows) console.log(`${r.layer} | ${r.roundTrips} | ${r.critical} | ${r.connects} | ${r.wallMs}`);
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(rows, null, 2));
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

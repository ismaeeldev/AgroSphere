// Module 15.1 (SRS 5.12a) - staging seed: the SAME versioned default content every approved tenant gets (seedDefaultCatalog +
// seedDefaultTenantContent, Module 2.7 / 7.2) plus a few SYNTHETIC test tenants, one per plan tier. Never copies real data (SRS
// 5.15), and is distinct from the production-only demo tenant (15.4): names are "Staging Test Co. (...)", subdomains stg-*.
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { seedDefaultCatalog } from "../../prisma/seed/seed-catalog";
import { seedDefaultTenantContent } from "@/lib/tenant-content-seed";

export const STAGING_PREFIX = "stg";
export const STAGING_TENANTS = [
  { key: "startup", plan: "startup" as const, name: "Staging Test Co. (Startup)" },
  { key: "standard", plan: "standard" as const, name: "Staging Test Co. (Standard)" },
  { key: "business", plan: "business" as const, name: "Staging Test Co. (Business)" },
  { key: "business2", plan: "business" as const, name: "Staging Test Co. (Business 2)" },
];

/** Pure guard: refuses unless this really is a staging deployment/database and nothing live is configured. */
export function assertStagingSeedAllowed(env: Record<string, string | undefined>): void {
  if (env.NEXT_PUBLIC_IS_STAGING !== "true") throw new Error("Refusing: NEXT_PUBLIC_IS_STAGING is not 'true' (this seed is for the staging environment only).");
  if ((env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_")) throw new Error("Refusing: a LIVE Stripe key is configured; staging must use test mode.");
  if (env.STRIPE_ALLOW_LIVE === "true") throw new Error("Refusing: STRIPE_ALLOW_LIVE=true must never be set on staging.");
  if ((env.STAGING_SEED_PASSWORD ?? "").length < 12) throw new Error("Refusing: set STAGING_SEED_PASSWORD (12+ characters) - the synthetic tenants' owner password.");
  const dbProblem = databaseLooksLikeProduction(env);
  if (dbProblem) throw new Error(`Refusing: ${dbProblem}`);
}

/** Lower-cased DB host with the Neon "-pooler" marker removed, so pooled and direct URLs of one endpoint compare equal. Never returns credentials. */
export function normalizeDbHost(raw: string | undefined): string | null {
  if (!raw) return null;
  let host: string;
  try { host = new URL(raw.trim()).hostname; } catch { host = raw.trim().replace(/^[a-z]+:\/\//i, "").replace(/^[^@/]*@/, "").split(/[/:?]/)[0] ?? ""; }
  host = host.toLowerCase().replace(/\.$/, "").replace(/-pooler(?=\.)/, "");
  return host || null;
}

/**
 * Returns a reason (never the URL) when DATABASE_URL points at a recorded production host (PRODUCTION_DATABASE_HOST,
 * comma-separated, optional) or looks like production (host or database name contains "prod" without a staging/stg marker).
 * Returns null when nothing is wrong or DATABASE_URL is unset.
 */
export function databaseLooksLikeProduction(env: Record<string, string | undefined>): string | null {
  const url = env.DATABASE_URL;
  const host = normalizeDbHost(url);
  if (!host) return null;
  const recorded = (env.PRODUCTION_DATABASE_HOST ?? "").split(",").map((h) => normalizeDbHost(h)).filter((h): h is string => !!h);
  if (recorded.includes(host)) return "DATABASE_URL host matches PRODUCTION_DATABASE_HOST (this is the production database).";
  let dbName = "";
  try { dbName = new URL((url as string).trim()).pathname.toLowerCase(); } catch { /* host-only check */ }
  const hay = `${host}${dbName}`;
  if (/prod/.test(hay) && !/stag|stg/.test(hay)) return "DATABASE_URL host or database name looks like production.";
  return null;
}

export interface StagingSeedResult { created: string[]; existing: string[] }

export async function seedStagingTenants(opts: { password: string; prefix?: string }): Promise<StagingSeedResult> {
  const prefix = opts.prefix ?? STAGING_PREFIX;
  const passwordHash = await bcrypt.hash(opts.password, 10);
  const res: StagingSeedResult = { created: [], existing: [] };
  for (const t of STAGING_TENANTS) {
    const subdomain = `${prefix}-${t.key}`;
    const have = await prisma.tenant.findUnique({ where: { subdomain }, select: { id: true } });
    if (have) { res.existing.push(subdomain); continue; }
    try {
    await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: { name: t.name, subdomain, businessCategory: "Synthetic test data", status: "active", plan: t.plan, ownerName: "Staging Owner", ownerEmail: `owner@${subdomain}.example.test`, chatbotEnabled: t.plan !== "startup", setupChecklistDismissedAt: new Date() },
        select: { id: true },
      });
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
      await tx.user.create({ data: { tenantId: tenant.id, roles: ["tenant_owner"], name: "Staging Owner", email: `owner@${subdomain}.example.test`, passwordHash, emailVerified: new Date() } });
      await seedDefaultCatalog(tenant.id, undefined, tx);
      await seedDefaultTenantContent(tx, tenant.id);
    }, { maxWait: 30_000, timeout: 120_000 });
    } catch (e) {
      // A concurrent seed run created it first (unique subdomain): that tenant is complete, so this is "existing", not a failure.
      if ((e as { code?: string }).code === "P2002") { res.existing.push(subdomain); continue; }
      throw e;
    }
    res.created.push(subdomain);
  }
  return res;
}

/** Lists tenants that are NOT synthetic staging tenants (or the demo tenant). A staging DB must return an empty list. */
export async function nonSyntheticTenants(prefix = STAGING_PREFIX): Promise<string[]> {
  const rows = await prisma.tenant.findMany({ select: { subdomain: true, isDemo: true } });
  return rows.filter((r) => !r.subdomain.startsWith(`${prefix}-`) && !r.isDemo).map((r) => r.subdomain);
}

/** Test cleanup: removes only tenants created by seedStagingTenants for `prefix`. */
export async function removeStagingTenants(prefix: string): Promise<number> {
  const tenants = await prisma.tenant.findMany({ where: { subdomain: { startsWith: `${prefix}-` } }, select: { id: true } });
  for (const { id } of tenants) {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${id}, true)`;
      await tx.sectionContent.deleteMany({ where: { tenantId: id } });
      await tx.product.deleteMany({ where: { tenantId: id } });
      await tx.category.deleteMany({ where: { tenantId: id } });
      await tx.user.deleteMany({ where: { tenantId: id } });
      await tx.tenantInvoiceCounter.deleteMany({ where: { tenantId: id } });
      await tx.tenant.delete({ where: { id } });
    }, { maxWait: 15_000, timeout: 60_000 });
  }
  return tenants.length;
}

import { Redis } from "@upstash/redis";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient, TenantStatus, PlanTier } from "@prisma/client";

// Tenant-resolution cache, per SRS 5.10.1 — runs on EVERY request via middleware.ts, so the
// common case (cache hit) must stay on the Edge runtime. Key prefix `tenant:{subdomain}` is
// established HERE and must never collide with other Redis consumers' prefixes (Module 3.4's
// password-reset rate limiter uses `ratelimit:reset:*`; Module 14.1's full rate-limiting system
// adds more later).
const KEY_PREFIX = "tenant:";
const TTL_SECONDS = 45; // within SRS's stated 30-60s window

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

export type CachedTenant = {
  tenantId: string;
  status: TenantStatus;
  plan: PlanTier;
  chatbotEnabled: boolean;
};

// Edge-compatible cache-MISS fallback query — deliberately NOT the standard `prisma` singleton
// from lib/prisma.ts, and deliberately NOT routed through withTenantContext/withPlatformContext.
// middleware.ts runs on the Edge runtime by default, where a standard `new PrismaClient()` call
// throws at runtime (not build time) — confirmed per this sub-module's own documented
// constraint, matching Module 2.1's PrismaNeon choice but as its own standalone client instance
// scoped to this one query. This is a legitimate, narrow RLS exception: it queries ONLY the
// Tenant table's own row by subdomain (never any tenant-scoped child data), and middleware has
// no session yet to derive an app.tenant_id from in the first place — there is no tenant context
// to set, since the entire point of this query IS resolving what that context should be.
function getEdgePrismaClient(): PrismaClient {
  const adapter = new PrismaNeon({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter });
}

export async function getCachedTenant(subdomain: string): Promise<CachedTenant | null> {
  const key = `${KEY_PREFIX}${subdomain}`;

  const cached = await redis.get<CachedTenant>(key);
  if (cached !== null) return cached;

  const prisma = getEdgePrismaClient();
  const tenant = await prisma.tenant.findUnique({
    where: { subdomain },
    select: { id: true, status: true, plan: true, chatbotEnabled: true },
  });

  if (!tenant) {
    // Do not cache a negative result under the same key shape as a positive one — an unknown
    // subdomain is rare and cheap to re-check; caching "null" risks a brief window where a
    // newly-approved tenant's subdomain is incorrectly treated as unknown if checked moments
    // before approval. Simplest correct behavior: don't cache misses at all.
    return null;
  }

  const result: CachedTenant = {
    tenantId: tenant.id,
    status: tenant.status,
    plan: tenant.plan,
    chatbotEnabled: tenant.chatbotEnabled,
  };

  // Redis SET is idempotent for an identical value — two near-simultaneous cache-miss requests
  // for the same subdomain both querying Postgres and both writing this same key is benign
  // last-write-wins behavior, not a race to coordinate against. No lock/single-flight needed.
  await redis.set(key, result, { ex: TTL_SECONDS });

  return result;
}

// Built now even though nothing calls it yet (Module 5/6 will, on tenant status/plan changes) —
// retrofitting cache invalidation onto code that doesn't already have the capability is a common,
// avoidable source of bugs later.
//
// Accepted staleness window: a request already mid-flight through a route handler when this
// fires for a concurrent suspend/plan-change action may read the pre-invalidation cached value
// for the remainder of that single request — bounded to that one in-flight request's duration,
// never the full TTL, and not a defense-in-depth violation since this is cache content, not
// session/role content (which IS re-derived per-request per SRS 5.1.5). The NEXT request always
// sees the post-invalidation value.
export async function invalidateTenantCache(subdomain: string): Promise<void> {
  await redis.del(`${KEY_PREFIX}${subdomain}`);
}

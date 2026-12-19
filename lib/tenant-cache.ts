import { Redis } from "@upstash/redis";
import { PrismaNeon } from "@prisma/adapter-neon";
import { guardAdapterPools } from "@/lib/db/pool-errors";
import { PrismaClient, TenantStatus, PlanTier } from "@prisma/client";

// Tenant-resolution cache, per SRS 5.10.1 — runs on EVERY request via middleware.ts, so the
// common case (cache hit) must stay on the Edge runtime. Key prefix `tenant:{subdomain}` is
// established HERE and must never collide with other Redis consumers' prefixes (Module 3.4's
// password-reset rate limiter uses `ratelimit:reset:*`; Module 14.1's full rate-limiting system
// adds more later).
const KEY_PREFIX = "tenant:";
const TTL_SECONDS = 45; // within SRS's stated 30-60s window

// B-10: this client sits on the hot path of EVERY request. The SDK default (5 retries with exponential backoff) made an unreachable Redis
// cost ~11 s per uncached tenant resolution before the Postgres fallback. One quick retry + a hard per-call deadline keeps an outage at
// well under a second of added latency.
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  retry: { retries: 1, backoff: () => 50 },
});
// Production keeps a tight deadline (Redis is next door and a slow call must fall back fast). In `next dev` the developer machine is usually far from the
// Upstash region (250-900 ms round trips), so 800 ms timed out on almost every call and then paid for Postgres as well; give it room there.
// REDIS_DEADLINE_MS overrides either.
export const REDIS_DEADLINE_MS = Number(process.env.REDIS_DEADLINE_MS) || (process.env.NODE_ENV === "development" ? 2500 : 800);
function deadline<T>(p: Promise<T>, ms = REDIS_DEADLINE_MS): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error("redis deadline exceeded")), ms); })]).finally(() => clearTimeout(t));
}

export type CachedTenant = {
  tenantId: string;
  status: TenantStatus;
  plan: PlanTier;
  chatbotEnabled: boolean;
  /** F-2773: the store's photo-diagnosis switch. */
  diagnosisEnabled: boolean;
  // Module 7.1 — `Tenant.deletedAt IS NOT NULL` (the 30-day soft-delete recovery window, SRS
  // 2.2.3), flattened to a boolean so the Storefront layout can block a soft-deleted tenant from
  // this SAME cached lookup, before any other tenant-data read. `status` alone can't express it:
  // delete never changes `status` (see schema.prisma's Tenant.suspensionReason note).
  isDeleted: boolean;
  /** SD-443: the tenant's subdomain and its VERIFIED custom domain (null = none). Both always present on current entries. */
  subdomain?: string;
  customDomain?: string | null;
  /** Module 17: per-tenant live-editor kill switch (Tenant.liveEditorDisabled); the proxy ignores the editor cookie when true. */
  liveEditorDisabled?: boolean;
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
let edgeClient: PrismaClient | null = null;
function getEdgePrismaClient(): PrismaClient {
  if (edgeClient) return edgeClient; // 14.8: reuse one client (was a new client per cache miss)
  const adapter = guardAdapterPools(new PrismaNeon({ connectionString: process.env.DATABASE_URL }));
  edgeClient = new PrismaClient({ adapter });
  return edgeClient;
}

// SF1 perf: in-process L1 in front of Redis. Each Upstash round trip is ~300 ms and one storefront request resolved the tenant
// twice (proxy + resolveStorefrontTenant), so a hit here saves both. Keyed by subdomain only (one entry = one tenant, never shared
// across tenants), 5 s TTL on top of Redis's 45 s: a suspend/plan change reaches a running server within 50 s at worst, was 45 s.
// invalidateTenantCache() clears the local entry immediately. Misses (unknown subdomain) are never cached, as before.
const L1_TTL_MS = 5_000;
const L1_MAX = 500;
const l1 = new Map<string, { exp: number; value: CachedTenant }>();
function l1Get(subdomain: string): CachedTenant | null {
  const hit = l1.get(subdomain);
  if (!hit) return null;
  if (hit.exp <= Date.now()) {
    l1.delete(subdomain);
    return null;
  }
  return hit.value;
}
function l1Set(subdomain: string, value: CachedTenant): void {
  if (l1.size >= L1_MAX) l1.delete(l1.keys().next().value as string); // oldest-inserted entry
  l1.set(subdomain, { exp: Date.now() + L1_TTL_MS, value });
}

// 14.8 single-flight: concurrent misses for one subdomain (outbreak spike after TTL expiry) share one DB read.
const inflight = new Map<string, Promise<CachedTenant | null>>();
export function getCachedTenant(subdomain: string): Promise<CachedTenant | null> {
  const local = l1Get(subdomain);
  if (local) return Promise.resolve(local);
  const existing = inflight.get(subdomain);
  if (existing) return existing;
  const p = loadTenant(subdomain).finally(() => inflight.delete(subdomain));
  inflight.set(subdomain, p);
  return p;
}

async function loadTenant(subdomain: string): Promise<CachedTenant | null> {
  const key = `${KEY_PREFIX}${subdomain}`;

  // Module 7.1 Pass IV (item 16): a Redis outage/timeout must degrade to a Postgres read, not take
  // every storefront down — observed live as connect timeouts to Upstash during testing. Cache
  // read/write failures are logged and treated as a miss / skipped write.
  let cached: CachedTenant | null = null;
  try {
    cached = await deadline(redis.get<CachedTenant>(key));
  } catch (err) {
    console.error("[tenant-cache] Redis read failed; falling back to Postgres", err);
  }
  // An entry written before Module 7.1 added `isDeleted` (still live for up to TTL_SECONDS after
  // deploy) is treated as a MISS rather than read as "not deleted" — a missing field must never
  // fail open on the soft-delete access-block.
  if (cached !== null && typeof cached.isDeleted === "boolean" && "customDomain" in cached && typeof cached.liveEditorDisabled === "boolean") {
    l1Set(subdomain, cached);
    return cached;
  }

  const prisma = getEdgePrismaClient();
  const tenant = await prisma.tenant.findUnique({
    where: { subdomain },
    select: { id: true, status: true, plan: true, chatbotEnabled: true, diagnosisEnabled: true, deletedAt: true, customDomain: true, customDomainVerifiedAt: true, liveEditorDisabled: true },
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
    diagnosisEnabled: tenant.diagnosisEnabled,
    isDeleted: tenant.deletedAt !== null,
    subdomain,
    liveEditorDisabled: tenant.liveEditorDisabled,
    customDomain: tenant.customDomainVerifiedAt && tenant.customDomain ? tenant.customDomain.toLowerCase() : null,
  };

  // Redis SET is idempotent for an identical value — two near-simultaneous cache-miss requests
  // for the same subdomain both querying Postgres and both writing this same key is benign
  // last-write-wins behavior, not a race to coordinate against. No lock/single-flight needed.
  try {
    await deadline(redis.set(key, result, { ex: TTL_SECONDS }));
  } catch (err) {
    console.error("[tenant-cache] Redis write failed; serving uncached", err);
  }

  l1Set(subdomain, result);
  return result;
}

// SD-443: custom-domain host -> tenant. Only a VERIFIED domain (customDomainVerifiedAt set) resolves; unverified or unknown = null.
// Short in-process cache only (the lookup is rare: hosts outside ROOT_DOMAIN), misses are cached 5 s to bound DB load from random Host headers.
const domL1 = new Map<string, { exp: number; value: CachedTenant | null }>();
export async function getCachedTenantByDomain(host: string): Promise<CachedTenant | null> {
  const h = host.toLowerCase().replace(/:[0-9]+$/, "");
  const hit = domL1.get(h);
  if (hit && hit.exp > Date.now()) return hit.value;
  const prisma = getEdgePrismaClient();
  const t = await prisma.tenant.findFirst({
    where: { customDomain: { equals: h, mode: "insensitive" }, customDomainVerifiedAt: { not: null } },
    select: { subdomain: true },
  });
  const value = t ? await getCachedTenant(t.subdomain) : null;
  if (domL1.size >= L1_MAX) domL1.delete(domL1.keys().next().value as string);
  domL1.set(h, { exp: Date.now() + L1_TTL_MS, value });
  return value;
}

// NOTE (Module 7.2 correction): this Upstash/TTL cache is for TENANT RESOLUTION only (SRS 5.10.1).
// CMS/theme content (TenantTheme, PageConfig, SectionContent) is cached per SRS 5.10.2 with
// Next.js tag-based revalidation instead — see lib/storefront/home-content.ts and tenant-theme.ts.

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
  l1.delete(subdomain);
  await deadline(redis.del(`${KEY_PREFIX}${subdomain}`), 2_000);
}

// The ONE place that decides which provider key a call uses (R-1, R-2). Takes tenantId explicitly so it works in background jobs.
// Order: own key; else trial key (Business, no own key, within trial/transition rules); else demo key (demo tenant); else refuse.
// A tenant with an own key NEVER falls back to a platform key (R-3). With AI_BYOK_ENFORCED off, behaviour is the legacy one:
// the platform key serves everyone exactly as before (R-31). The demo tenant resolves to the platform key on and off (section 11).
// This is the only file allowed to read provider keys from process.env.
import { decryptProviderKey } from "./byok/key-crypto";

export type AiProvider = "openai" | "anthropic" | "kindwise";
export type KeySource = "tenant" | "trial" | "demo" | "platform_legacy";
export type RefusalReason = "tenant_unknown" | "plan_not_allowed" | "no_key" | "key_invalid" | "out_of_credit" | "trial_disabled" | "platform_key_missing" | "key_unavailable";

export type ResolvedKey = { ok: true; key: string; source: KeySource; provider: AiProvider; tenantId: string; revision: number | null };
export type Refusal = { ok: false; reason: RefusalReason; provider: AiProvider; tenantId: string };
export type Resolution = ResolvedKey | Refusal;

export interface ResolverSettings {
  killSwitch: boolean;
  transitionAt: Date | null;
}
export interface ResolverDeps {
  flagOn(): boolean;
  tenant(tenantId: string): Promise<{ plan: string; isDemo: boolean } | null>;
  tenantKey(tenantId: string, provider: AiProvider): Promise<{ key: string; status: string; revision?: number } | null>;
  platformKey(provider: AiProvider): string | undefined;
  settings(): Promise<ResolverSettings>;
  now(): Date;
}

export function byokEnforced(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.AI_BYOK_ENFORCED ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "on";
}

export function platformKeyFromEnv(provider: AiProvider, env: Record<string, string | undefined> = process.env): string | undefined {
  const raw = provider === "openai" ? env.OPENAI_API_KEY : provider === "anthropic" ? env.ANTHROPIC_API_KEY : env.KINDWISE_API_KEY;
  const v = (raw ?? "").trim();
  return v && v !== "your_openai_api_key_here" ? v : undefined;
}

export async function resolveAiKey(input: { tenantId: string; provider: AiProvider }, deps: ResolverDeps = defaultDeps()): Promise<Resolution> {
  const { tenantId, provider } = input;
  const refuse = (reason: RefusalReason): Refusal => ({ ok: false, reason, provider, tenantId });
  const ok = (key: string, source: KeySource, revision: number | null = null): ResolvedKey => ({ ok: true, key, source, provider, tenantId, revision });
  if (!tenantId) return refuse("tenant_unknown");
  const t = await deps.tenant(tenantId);
  if (!t) return refuse("tenant_unknown");
  const platform = deps.platformKey(provider);

  // Demo tenant: platform key, flag on or off, never subject to key-required / trial / transition rules (section 11).
  if (t.isDemo) return platform ? ok(platform, "demo") : refuse("platform_key_missing");

  // Flag off: legacy behaviour untouched (platform key for everyone, plan caps enforced elsewhere as before).
  if (!deps.flagOn()) return platform ? ok(platform, "platform_legacy") : refuse("platform_key_missing");

  if (t.plan !== "business") return refuse("plan_not_allowed");

  const own = await deps.tenantKey(tenantId, provider);
  if (own) {
    if (own.status === "invalid") return refuse("key_invalid");
    if (own.status === "out_of_credit") return refuse("out_of_credit");
    return ok(own.key, "tenant", own.revision ?? null);
  }
  if (provider === "anthropic") return refuse("no_key"); // the trial never serves the optional fallback vendor

  const s = await deps.settings();
  if (s.transitionAt && deps.now() < s.transitionAt) return platform ? ok(platform, "platform_legacy") : refuse("platform_key_missing");
  if (s.killSwitch) return refuse("trial_disabled");
  return platform ? ok(platform, "trial") : refuse("platform_key_missing");
}

// ---- production dependencies (lazy: importing this file must not touch the DB or Redis) ----------------------------------
const TENANT_TTL_MS = 60_000;
const KEY_TTL_MS = 60_000; // R-14: decrypted keys live in process memory for at most 60 s
const tenantCache = new Map<string, { v: { plan: string; isDemo: boolean } | null; at: number }>();
type CachedKey = { key: string; status: string; revision: number; at: number };
let redisClient: { get(k: string): Promise<unknown>; eval(script: string, keys: string[], args: unknown[]): Promise<unknown> } | null = null;

async function redis() {
  if (redisClient) return redisClient;
  const { Redis } = await import("@upstash/redis");
  redisClient = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! }) as never;
  return redisClient!;
}
const revKey = (tenantId: string, provider: string) => `ai:keyrev:${tenantId}:${provider}`;

export interface KeyCacheDeps {
  now(): number;
  ttlMs: number;
  /** Shared revision number (Redis in production); null = unreachable (the TTL is then the worst-case window). */
  revision(tenantId: string, provider: AiProvider): Promise<number | null>;
  /** Decrypted key + status for the tenant, or null when no key exists. Throwing = undecryptable. */
  load(tenantId: string, provider: AiProvider): Promise<{ key: string; status: string } | null>;
}

/** R-14 / R-35: per-process decrypted-key cache (<= 60 s) validated on every call against the shared revision number. */
export function createKeyCache(d: KeyCacheDeps) {
  const m = new Map<string, CachedKey>();
  return {
    async get(tenantId: string, provider: AiProvider): Promise<{ key: string; status: string; revision?: number } | null> {
      const ck = `${tenantId}:${provider}`;
      const hit = m.get(ck);
      if (hit && d.now() - hit.at < d.ttlMs) {
        const rev = await d.revision(tenantId, provider);
        if (rev === null || rev === hit.revision) return { key: hit.key, status: hit.status, revision: hit.revision };
        m.delete(ck);
      }
      // Read the revision BEFORE the row: a bump landing between the two reads then makes this entry look stale on its next use
      // (reading it after would pair an OLD key with the NEW revision and serve a rotated key for up to 60 s).
      const revision = (await d.revision(tenantId, provider)) ?? 0;
      let row: { key: string; status: string } | null;
      try {
        row = await d.load(tenantId, provider);
      } catch (e) {
        console.error(`[ai-keys] could not decrypt a stored key (${(e as Error).name})`); // never the key or the ciphertext
        m.delete(ck);
        return { key: "", status: "invalid" };
      }
      if (!row) {
        m.delete(ck);
        return null;
      }
      m.set(ck, { key: row.key, status: row.status, revision, at: d.now() });
      return { key: row.key, status: row.status, revision };
    },
    drop(tenantId: string, provider: AiProvider) {
      m.delete(`${tenantId}:${provider}`);
    },
    clear(tenantId?: string) {
      if (!tenantId) return void m.clear();
      for (const k of [...m.keys()]) if (k.startsWith(`${tenantId}:`)) m.delete(k);
    },
  };
}

const defaultKeyCache = createKeyCache({
  now: () => Date.now(),
  ttlMs: KEY_TTL_MS,
  async revision(tenantId, provider) {
    try {
      const v = await (await redis()).get(revKey(tenantId, provider));
      return v === null || v === undefined ? 0 : Number(v) || 0;
    } catch {
      return null; // Redis down: the 60 s TTL is the worst-case window (R-35)
    }
  },
  async load(tenantId, provider) {
    const { withTenantContext } = await import("@/lib/auth-db");
    const row = await withTenantContext(tenantId, (tx) => tx.tenantAiKey.findUnique({ where: { tenantId_provider: { tenantId, provider } }, select: { ciphertext: true, status: true } }));
    return row ? { key: decryptProviderKey(tenantId, provider, row.ciphertext), status: row.status } : null;
  },
});

/** R-35: bump the per-tenant revision number (a number only) so every instance drops its cached key on the next call. */
export async function bumpKeyRevision(tenantId: string, provider: AiProvider): Promise<void> {
  defaultKeyCache.drop(tenantId, provider);
  try {
    await (await redis()).eval("return redis.call('INCR', KEYS[1])", [revKey(tenantId, provider)], []);
  } catch (e) {
    console.error("[ai-keys] could not bump key revision; other instances expire their cache within 60 s", (e as Error).message);
  }
}
export function clearKeyCache(tenantId?: string): void {
  defaultKeyCache.clear(tenantId);
}
const loadTenantKey = (tenantId: string, provider: AiProvider) => defaultKeyCache.get(tenantId, provider);

let deps_: ResolverDeps | null = null;
let depsOverride: ResolverDeps | null = null;
/** Test seam only: replaces the production dependencies (database, Redis, env). Pass null to restore. */
export function __setResolverDeps(d: ResolverDeps | null): void {
  depsOverride = d;
}
function defaultDeps(): ResolverDeps {
  if (depsOverride) return depsOverride;
  return (deps_ ??= {
    flagOn: () => byokEnforced(),
    async tenant(tenantId) {
      const hit = tenantCache.get(tenantId);
      if (hit && Date.now() - hit.at < TENANT_TTL_MS) return hit.v;
      const { prisma } = await import("@/lib/prisma"); // Tenant is the RLS root: plain read by primary key
      const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, isDemo: true, status: true, deletedAt: true } });
      const v = t && t.status === "active" && !t.deletedAt ? { plan: t.plan, isDemo: t.isDemo } : null;
      tenantCache.set(tenantId, { v, at: Date.now() });
      return v;
    },
    tenantKey: loadTenantKey,
    platformKey: (p) => platformKeyFromEnv(p),
    async settings() {
      const { getTrialSettings } = await import("./byok/trial-settings");
      const s = await getTrialSettings();
      return { killSwitch: s.killSwitch, transitionAt: s.transitionAt };
    },
    now: () => new Date(),
  });
}

import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { prisma } from "@/lib/prisma";
import { disableFlagMemoForTests, invalidateFlagMemo } from "@/lib/guards/flag-memo";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { rowDef } from "@/lib/billing/feature-matrix";
import { overridableFeatureError, parseRolloutPercent, resolveFlag, flagTenantCacheKey } from "./flag-rollout";

// Module 13.3 follow-up - persisted per-tenant feature-flag overrides and per-feature rollout percent.
// Precedence (flag-rollout.ts resolveFlag): tenant override > rollout percent > the tier default read by lib/billing/feature-flags.ts.
// RLS since 16.1 (tenant sees only its own row, writes are platform-context only). Reads are cached in Redis (when configured) under tenant-scoped keys and every write
// deletes the affected keys; the TTL is the backstop. The cache never crosses tenants: override keys carry the tenantId (flagTenantCacheKey).

export const OVERRIDE_ACTION = AUDIT_ACTIONS.FEATURE_FLAG_TENANT_OVERRIDE_EDITED;
export const ROLLOUT_ACTION = AUDIT_ACTIONS.FEATURE_FLAG_ROLLOUT_EDITED;
const TTL = 30;
const rolloutKey = (featureKey: string) => `featureFlagRollout:${featureKey}`;

export interface OverrideCache {
  get(k: string): Promise<string | null>;
  set(k: string, v: string, ttl: number): Promise<void>;
  del(ks: string[]): Promise<void>;
}
let cache: OverrideCache | null | undefined;
export function setOverrideCacheForTests(c: OverrideCache | null): void {
  disableFlagMemoForTests();
  cache = c;
}
async function getCache(): Promise<OverrideCache | null> {
  if (cache !== undefined) return cache;
  cache = null;
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      const { Redis } = await import("@upstash/redis");
      const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN });
      cache = {
        get: async (k) => {
          const v = await r.get<unknown>(k);
          return v === null || v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v);
        },
        set: async (k, v, ttl) => void (await r.set(k, v, { ex: ttl })),
        del: async (ks) => void (ks.length ? await r.del(...ks) : 0),
      };
    } catch {
      cache = null;
    }
  }
  return cache;
}

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const c = await getCache();
  if (c) {
    try {
      const hit = await c.get(key);
      if (hit !== null) return JSON.parse(hit) as T;
    } catch {
      /* fall through to the database */
    }
  }
  const v = await load();
  if (c) {
    try {
      await c.set(key, JSON.stringify(v), TTL);
    } catch {
      /* best effort */
    }
  }
  return v;
}

async function invalidate(keys: string[]): Promise<boolean> {
  invalidateFlagMemo(); // this instance's plan-gate memo; other instances age out within its 15 s TTL
  const c = await getCache();
  if (!c) return true;
  try {
    await c.del(keys);
    return true;
  } catch (e) {
    console.error("[flag-overrides] cache invalidation failed (expires within the TTL):", e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * `null` = neither an override nor a rollout applies, so the caller keeps the tier default. Never throws: a failure here must not
 * lock a tenant out, so the tier default applies (and the error is logged).
 */
export async function resolveTenantFlagOverride(tenantId: string, featureKey: string): Promise<{ enabled: boolean; source: "override" | "rollout" } | null> {
  try {
    const [ov, ro] = await Promise.all([
      // 16.1: the table is RLS-protected, so the read runs inside the tenant's own context (it can only ever see its own row).
      cached<boolean | null>(flagTenantCacheKey(tenantId, featureKey), async () => (await withTenantContext(tenantId, (tx) => tx.featureFlagTenantOverride.findUnique({ where: { tenantId_featureKey: { tenantId, featureKey } }, select: { enabled: true, expiresAt: true } })).then((row) => (row && row.expiresAt && row.expiresAt.getTime() <= Date.now() ? null : row)))?.enabled ?? null),
      cached<number | null>(rolloutKey(featureKey), async () => (await prisma.featureFlagRollout.findUnique({ where: { featureKey }, select: { rolloutPercent: true } }))?.rolloutPercent ?? null),
    ]);
    const r = resolveFlag({ featureKey, tenantId, defaultEnabled: false, override: ov, rolloutPercent: ro });
    return r.source === "default" ? null : { enabled: r.enabled, source: r.source };
  } catch (err) {
    console.error("[flag-overrides] read failed, using the tier default:", err instanceof Error ? err.message : err);
    return null;
  }
}

export interface FlagOverrideState {
  rollouts: { featureKey: string; rolloutPercent: number }[];
  overrides: { id: string; tenantId: string; tenantName: string; featureKey: string; enabled: boolean; updatedAt: string; expiresAt: string | null; reason: string | null }[];
}

export async function loadFlagOverrideState(): Promise<FlagOverrideState> {
  const [rollouts, overrides] = await Promise.all([
    prisma.featureFlagRollout.findMany({ orderBy: { featureKey: "asc" } }),
    withPlatformContext((tx) => tx.featureFlagTenantOverride.findMany({ orderBy: [{ featureKey: "asc" }, { updatedAt: "desc" }], take: 500 })),
  ]);
  const names = new Map(
    (await prisma.tenant.findMany({ where: { id: { in: [...new Set(overrides.map((o) => o.tenantId))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]),
  );
  return {
    rollouts: rollouts.map((r) => ({ featureKey: r.featureKey, rolloutPercent: r.rolloutPercent })),
    overrides: overrides.map((o) => ({ id: o.id, tenantId: o.tenantId, tenantName: names.get(o.tenantId) ?? "Unknown store", featureKey: o.featureKey, enabled: o.enabled, updatedAt: o.updatedAt.toISOString(), expiresAt: o.expiresAt ? o.expiresAt.toISOString() : null, reason: o.reason ?? null })),
  };
}

export interface FlagActor {
  id: string | null;
  name: string;
}
export type FlagWriteResult = { ok: true; changed: boolean; cacheInvalidated: boolean } | { ok: false; code: "invalid" | "not_found"; message: string };

/** Sets (enabled true/false) or clears (null) a tenant's override. One audit row per real change. */
export const OVERRIDE_MAX_DAYS = 365;
export const OVERRIDE_REASON_MIN = 10;
export const OVERRIDE_REASON_MAX = 300;

/** F-627: turning a feature ON for one store needs a reason and an expiry (1 to 365 days ahead); turning it off or clearing needs neither. */
export function overrideTermsError(enabled: boolean | null, terms: { reason?: string | null; expiresAt?: Date | null }, now = new Date()): string | null {
  if (enabled !== true) return null;
  const reason = (terms.reason ?? "").trim();
  if (reason.length < OVERRIDE_REASON_MIN || reason.length > OVERRIDE_REASON_MAX) return `Give a reason of ${OVERRIDE_REASON_MIN} to ${OVERRIDE_REASON_MAX} characters for granting a feature outside the plan.`;
  const at = terms.expiresAt;
  if (!at || Number.isNaN(at.getTime())) return "Choose when this override ends.";
  if (at.getTime() <= now.getTime()) return "The end date must be in the future.";
  if (at.getTime() > now.getTime() + OVERRIDE_MAX_DAYS * 86_400_000) return `An override can last at most ${OVERRIDE_MAX_DAYS} days.`;
  return null;
}

export async function setTenantOverride(tenantId: string, featureKey: string, enabled: boolean | null, actor: FlagActor, terms: { reason?: string | null; expiresAt?: Date | null } = {}): Promise<FlagWriteResult> {
  const bad = overridableFeatureError(rowDef(featureKey));
  if (bad) return { ok: false, code: "invalid", message: bad };
  if (enabled !== null && typeof enabled !== "boolean") return { ok: false, code: "invalid", message: "Override must be on, off or cleared." };
  const termsBad = overrideTermsError(enabled, terms);
  if (termsBad) return { ok: false, code: "invalid", message: termsBad };
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true } });
  if (!tenant) return { ok: false, code: "not_found", message: "Store not found." };
  const changed = await withPlatformContext(async (tx) => {
    const cur = await tx.featureFlagTenantOverride.findUnique({ where: { tenantId_featureKey: { tenantId, featureKey } } });
    const before = cur?.enabled ?? null;
    const newExpiry = enabled === true ? (terms.expiresAt ?? null) : null;
    if (before === enabled && (cur?.expiresAt?.getTime() ?? null) === (newExpiry?.getTime() ?? null)) return false;
    if (enabled === null) await tx.featureFlagTenantOverride.delete({ where: { id: cur!.id } });
    else await tx.featureFlagTenantOverride.upsert({ where: { tenantId_featureKey: { tenantId, featureKey } }, create: { tenantId, featureKey, enabled, expiresAt: newExpiry, reason: enabled === true ? (terms.reason ?? "").trim() : null }, update: { enabled, expiresAt: newExpiry, reason: enabled === true ? (terms.reason ?? "").trim() : null } });
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: OVERRIDE_ACTION, targetType: "FeatureFlagOverride", targetId: tenantId, metadata: { tenantId, tenantName: tenant.name, featureKey, before, after: enabled, expiresAt: enabled === true ? (terms.expiresAt?.toISOString() ?? null) : null, reason: enabled === true ? (terms.reason ?? "").trim() : null } },
    });
    return true;
  });
  const cacheInvalidated = await invalidate([flagTenantCacheKey(tenantId, featureKey)]);
  return { ok: true, changed, cacheInvalidated };
}

/** Sets (0..100) or clears (null) a feature's rollout percent. */
export async function setRollout(featureKey: string, raw: unknown, actor: FlagActor): Promise<FlagWriteResult> {
  const bad = overridableFeatureError(rowDef(featureKey));
  if (bad) return { ok: false, code: "invalid", message: bad };
  const p = parseRolloutPercent(raw);
  if (!p.ok) return { ok: false, code: "invalid", message: p.message };
  const changed = await withPlatformContext(async (tx) => {
    const cur = await tx.featureFlagRollout.findUnique({ where: { featureKey } });
    const before = cur?.rolloutPercent ?? null;
    if (before === p.percent) return false;
    if (p.percent === null) await tx.featureFlagRollout.delete({ where: { featureKey } });
    else await tx.featureFlagRollout.upsert({ where: { featureKey }, create: { featureKey, rolloutPercent: p.percent }, update: { rolloutPercent: p.percent } });
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: ROLLOUT_ACTION, targetType: "FeatureFlagRollout", targetId: featureKey, metadata: { featureKey, before, after: p.percent } },
    });
    return true;
  });
  const cacheInvalidated = await invalidate([rolloutKey(featureKey)]);
  return { ok: true, changed, cacheInvalidated };
}

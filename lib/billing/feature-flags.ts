import type { PlanTier } from "@prisma/client";
import { disableFlagMemoForTests, invalidateFlagMemo } from "@/lib/guards/flag-memo";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { validateMatrixEdits, type CellEdit } from "./feature-matrix";

// Module 13.1 - the FeatureFlag read path + the editor's write path.
//
// CACHE (the mechanism the spec asked us to find): Module 3.3's requirePlan has NO cache - it reads Tenant.plan fresh from the
// database on every call (lib/guards/require-plan.ts), and the `tenant:{subdomain}` Redis key (lib/tenant-cache.ts, 45s) is only the
// middleware's tenant-resolution cache. There is no per-tenant `tenant:{id}:plan` key. This module ADDS the one new cache
// dimension the spec describes: global-per-tier `featureFlag:{tier}:{featureKey}`, shared (Redis) so invalidation reaches every
// server instance. It is keyed by TIER, never by tenant, so one tenant can never read another tenant's value; the tenant's own
// tier is still read fresh by requirePlan on every call.

export interface FlagValue {
  enabled: boolean;
  numericLimit: number | null;
}

export interface FlagCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(keys: string[]): Promise<void>;
  incr(key: string): Promise<number>;
  getCounter(key: string): Promise<number>;
}

export const FLAG_TTL_SECONDS = 60;
export const flagKey = (tier: PlanTier, featureKey: string) => `featureFlag:${tier}:${featureKey}`;
const genKey = (tier: PlanTier) => `featureFlagGen:${tier}`;

export function createMemoryFlagCache(): FlagCache & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => void store.set(k, v),
    del: async (ks) => void ks.forEach((k) => store.delete(k)),
    incr: async (k) => {
      const n = Number(store.get(k) ?? 0) + 1;
      store.set(k, String(n));
      return n;
    },
    getCounter: async (k) => Number(store.get(k) ?? 0),
  };
}

let cache: FlagCache | null = null;
let cacheResolved = false;

async function redisCache(): Promise<FlagCache | null> {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) return null;
  const { Redis } = await import("@upstash/redis");
  const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN });
  return {
    get: async (k) => {
      const v = await r.get<unknown>(k);
      return v === null || v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v);
    },
    set: async (k, v, ttl) => void (await r.set(k, v, { ex: ttl })),
    del: async (ks) => void (ks.length ? await r.del(...ks) : 0),
    incr: async (k) => r.incr(k),
    getCounter: async (k) => Number((await r.get<number | string>(k)) ?? 0),
  };
}

/** Tests inject an in-memory cache (or null for "no cache"). */
export function setFlagCacheForTests(c: FlagCache | null): void {
  disableFlagMemoForTests();
  cache = c;
  cacheResolved = true;
}

async function getCache(): Promise<FlagCache | null> {
  if (cacheResolved) return cache;
  try {
    cache = await redisCache();
  } catch {
    cache = null;
  }
  cacheResolved = true;
  return cache;
}

/** Cache-aside read. A cache failure degrades to the database; a missing row returns null (callers fall back to plan rank). */
export async function getFeatureFlag(tier: PlanTier, featureKey: string): Promise<FlagValue | null> {
  const c = await getCache();
  const key = flagKey(tier, featureKey);
  let gen = 0;
  if (c) {
    try {
      const hit = await c.get(key);
      if (hit) return JSON.parse(hit) as FlagValue;
      gen = await c.getCounter(genKey(tier));
    } catch (err) {
      console.error("[feature-flags] cache read failed, using DB:", err instanceof Error ? err.message : err);
    }
  }
  const row = await prisma.featureFlag.findUnique({
    where: { tier_featureKey: { tier, featureKey } },
    select: { enabled: true, numericLimit: true },
  });
  if (!row) return null;
  if (c) {
    try {
      // Fill only if no invalidation happened since we started reading: a value read before a concurrent edit
      // committed must not repopulate the cache after that edit invalidated it.
      if ((await c.getCounter(genKey(tier))) === gen) await c.set(key, JSON.stringify(row), FLAG_TTL_SECONDS);
    } catch {
      /* cache write is best-effort */
    }
  }
  return row;
}

export async function invalidateFeatureFlags(cells: ReadonlyArray<{ tier: PlanTier; featureKey: string }>): Promise<boolean> {
  invalidateFlagMemo(); // this instance's plan-gate memo (lib/guards/flag-memo.ts); other instances age out within its 15 s TTL
  const c = await getCache();
  if (!c) return true; // no shared cache configured: every read already hits the DB
  try {
    const tiers = [...new Set(cells.map((x) => x.tier))];
    for (const t of tiers) await c.incr(genKey(t));
    await c.del(cells.map((x) => flagKey(x.tier, x.featureKey)));
    return true;
  } catch (err) {
    console.error("[feature-flags] cache invalidation failed (entries expire within the TTL):", err instanceof Error ? err.message : err);
    return false;
  }
}

export async function getNumericLimit(tier: PlanTier, featureKey: string): Promise<{ found: boolean; enabled: boolean; limit: number | null }> {
  const f = await getFeatureFlag(tier, featureKey);
  return f ? { found: true, enabled: f.enabled, limit: f.numericLimit } : { found: false, enabled: false, limit: null };
}

export interface MatrixActor {
  id: string | null;
  name: string;
}
export type SaveMatrixResult =
  | { ok: true; changed: number; cacheInvalidated: boolean }
  | { ok: false; code: "invalid" | "conflict" | "not_found"; errors: string[] };

export type MatrixEdit = CellEdit & { before: { enabled: boolean; numericLimit: number | null } };

/**
 * Applies edits atomically. Each edit carries the `before` the editor saw; a mismatch with the row-locked current value is a 409
 * conflict (two admins editing concurrently never silently overwrite each other). One AuditLog row per changed cell, before/after.
 */
export async function saveFeatureMatrix(edits: ReadonlyArray<MatrixEdit>, actor: MatrixActor): Promise<SaveMatrixResult> {
  const v = validateMatrixEdits(edits);
  if (!v.ok) return { ok: false, code: "invalid", errors: v.errors };
  if (edits.length === 0) return { ok: true, changed: 0, cacheInvalidated: true };

  // Aborts THROW so the whole transaction rolls back (a plain return would commit the cells already updated).
  class MatrixAbort extends Error {
    constructor(readonly code: "conflict" | "not_found") {
      super(code);
    }
  }
  let result: { changed: number } | { error: "conflict" | "not_found" };
  try {
  result = await withPlatformContext(async (tx) => {
    let changed = 0;
    // Lock the rows in ONE global order: two admins saving overlapping batches in different orders would otherwise take the
    // FOR UPDATE locks in opposite orders and Postgres aborts one of them with a deadlock (40P01 -> an unhandled 500).
    const ordered = [...edits].sort((a, b) => (a.tier === b.tier ? a.featureKey.localeCompare(b.featureKey) : a.tier.localeCompare(b.tier)));
    for (const e of ordered) {
      const rows = await tx.$queryRaw<{ id: string; enabled: boolean; numericLimit: number | null }[]>(
        Prisma.sql`SELECT "id","enabled","numericLimit" FROM "FeatureFlag" WHERE "tier" = ${e.tier}::"PlanTier" AND "featureKey" = ${e.featureKey} FOR UPDATE`
      );
      const cur = rows[0];
      if (!cur) throw new MatrixAbort("not_found");
      if (cur.enabled !== e.before.enabled || cur.numericLimit !== e.before.numericLimit) throw new MatrixAbort("conflict");
      if (cur.enabled === e.enabled && cur.numericLimit === e.numericLimit) continue;
      await tx.featureFlag.update({ where: { id: cur.id }, data: { enabled: e.enabled, numericLimit: e.numericLimit } });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          actorNameSnapshot: actor.name,
          tenantId: null,
          action: AUDIT_ACTIONS.FEATURE_FLAG_EDITED,
          targetType: "FeatureFlag",
          targetId: cur.id,
          metadata: {
            tier: e.tier,
            featureKey: e.featureKey,
            before: { enabled: cur.enabled, numericLimit: cur.numericLimit },
            after: { enabled: e.enabled, numericLimit: e.numericLimit },
          },
        },
      });
      changed += 1;
    }
    return { changed };
  });
  } catch (err) {
    if (err instanceof MatrixAbort) result = { error: err.code };
    else throw err;
  }
  if ("error" in result) {
    return {
      ok: false,
      code: result.error,
      errors: [result.error === "conflict" ? "These settings were changed by someone else. Reload and try again." : "Unknown feature cell."],
    };
  }
  // Invalidate AFTER commit so a reader refilling in between sees the new row.
  const cacheInvalidated = await invalidateFeatureFlags(edits);
  return { ok: true, changed: result.changed, cacheInvalidated };
}

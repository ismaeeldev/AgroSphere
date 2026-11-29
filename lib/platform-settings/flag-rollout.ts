import { createHash } from "node:crypto";

// Module 13.3 - pure feature-flag resolution: tenant override > rollout percent > tier default.
// Deterministic bucketing: sha256(`${featureKey}:${tenantId}`) -> 0..99, so a tenant keeps its bucket across calls/servers and
// raising the percent only ever ADDS tenants (monotonic). Persistence of overrides/rollout is not built (needs a schema decision);
// callers pass them in. Cache key for any future cache MUST include tenantId (see flagTenantCacheKey) and be invalidated on edit.
export function rolloutBucket(featureKey: string, tenantId: string): number {
  const h = createHash("sha256").update(`${featureKey}:${tenantId}`).digest();
  return h.readUInt32BE(0) % 100;
}

export interface FlagResolution { enabled: boolean; source: "override" | "rollout" | "default" }

export function resolveFlag(args: { featureKey: string; tenantId: string; defaultEnabled: boolean; override?: boolean | null; rolloutPercent?: number | null }): FlagResolution {
  if (typeof args.override === "boolean") return { enabled: args.override, source: "override" };
  const p = args.rolloutPercent;
  if (typeof p === "number" && Number.isFinite(p)) {
    return { enabled: rolloutBucket(args.featureKey, args.tenantId) < Math.min(100, Math.max(0, p)), source: "rollout" };
  }
  return { enabled: args.defaultEnabled, source: "default" };
}

export const flagTenantCacheKey = (tenantId: string, featureKey: string) => `featureFlag:tenant:${tenantId}:${featureKey}`;

// ---- 13.3 follow-up: input validation for the persisted overrides / rollout (pure). ----
export type RolloutInput = { ok: true; percent: number | null } | { ok: false; message: string };

/** `null` / "" clears the rollout; otherwise a whole number 0..100. */
export function parseRolloutPercent(raw: unknown): RolloutInput {
  if (raw === null || raw === undefined || raw === "") return { ok: true, percent: null };
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0 || raw > 100) return { ok: false, message: "Rollout must be a whole number from 0 to 100." };
  return { ok: true, percent: raw };
}

/** Only non-core boolean module rows may be overridden or rolled out; core features stay always on and limits are numeric (tier-only). */
export function overridableFeatureError(def: { kind: string; core?: boolean } | undefined): string | null {
  if (!def) return "Unknown feature.";
  if (def.kind !== "module") return "Only module availability can be overridden, not plan limits.";
  if (def.core) return "Core features are always on and cannot be overridden.";
  return null;
}

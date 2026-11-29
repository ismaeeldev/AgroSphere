import { getPlatformMRR, getPlatformMRRByTier } from "@/lib/billing/platform-mrr";
import { getNrr } from "@/lib/billing/mrr-snapshot";
import {
  getAiUsageSummary,
  getDormantTenantCount,
  getCohortRetention,
  getDormantTenantIds,
  getLeaderboard,
  getPgvectorSize,
  getPlanTierDistribution,
  getPlatformGmv,
  getSignupTrend,
  getTenantStatusCounts,
} from "@/lib/platform-analytics-db";
import { cached, getKvStore, type KvStore } from "./cache";
import { getDormantRule } from "./settings";
import {
  aiCostPlatformKey,
  dashboardCacheKey,
  leaderboardCacheKey,
  pgvectorSnapshotKey,
  trendCacheKey,
  type AnalyticsWindow,
  type LeaderboardMetric,
} from "./shared";

// Module 13.2 - one loader per dashboard widget. Each is independently cached (60 s) and independently fails (the page isolates
// each in its own boundary). MRR is deliberately NOT cached and NOT recomputed: it is Module 13.1's getPlatformMRR(), verbatim.

export const loadMrr = () => getPlatformMRR();
export const loadMrrByTier = () => getPlatformMRRByTier();
export const loadNrr = () => cached(dashboardCacheKey("nrr:30"), () => getNrr(30));
export const loadCohorts = () => cached(dashboardCacheKey("cohorts:12"), () => getCohortRetention(12));
export const loadStatusCounts = () => cached(dashboardCacheKey("tenant-status"), () => getTenantStatusCounts());
export const loadPlanTiers = () => cached(dashboardCacheKey("plan-tiers"), () => getPlanTierDistribution());
export const loadGmv = () => cached(dashboardCacheKey("gmv"), () => getPlatformGmv());
export const loadTrend = (w: AnalyticsWindow) => cached(trendCacheKey(w), () => getSignupTrend(w));
export const loadLeaderboard = (m: LeaderboardMetric, w: AnalyticsWindow) => cached(leaderboardCacheKey(m, w), () => getLeaderboard(m, w));

export async function loadDormant() {
  const rule = await getDormantRule(); // live: an edit changes the key, so it applies on the next load
  const count = await cached(dashboardCacheKey(`dormant:${rule.threshold}:${rule.windowDays}`), () => getDormantTenantCount(rule.threshold, rule.windowDays));
  return { count, ...rule };
}

/** Ids of the dormant tenants (same rule + same SQL body as the tile count) for /super-admin/tenants?filter=dormant. Cached 60 s. */
export async function loadDormantTenantIds(): Promise<string[]> {
  const rule = await getDormantRule();
  return cached(dashboardCacheKey(`dormant-ids:${rule.threshold}:${rule.windowDays}`), () => getDormantTenantIds(rule.threshold, rule.windowDays));
}

export interface AiCostToday { openaiUsd: number; kindwiseCredits: number; tenants: number; computedAt: string }
export async function readAiCostToday(day: string, store?: KvStore): Promise<AiCostToday | null> {
  try {
    const raw = await (store ?? getKvStore()).get(aiCostPlatformKey(day));
    if (!raw) return null;
    const v = JSON.parse(raw) as { openaiMicro: number; kindwiseMicro: number; tenants: number; computedAt: string };
    return { openaiUsd: v.openaiMicro / 1e6, kindwiseCredits: v.kindwiseMicro / 1e6, tenants: v.tenants, computedAt: v.computedAt };
  } catch {
    return null;
  }
}

export async function loadAiUsage() {
  const day = new Date().toISOString().slice(0, 10);
  const [summary, today] = await Promise.all([cached(dashboardCacheKey("ai-usage"), () => getAiUsageSummary()), readAiCostToday(day)]);
  return { summary, today };
}

export async function loadPgvector() {
  const size = await cached(dashboardCacheKey("pgvector"), () => getPgvectorSize());
  const now = Date.now();
  const days = Array.from({ length: 30 }, (_, i) => new Date(now - (29 - i) * 86_400_000).toISOString().slice(0, 10));
  let trend: { day: string; bytes: number | null }[] = days.map((day) => ({ day, bytes: null }));
  try {
    const vals = await getKvStore().mget(days.map(pgvectorSnapshotKey));
    trend = days.map((day, i) => ({ day, bytes: vals[i] ? Number(JSON.parse(vals[i]!).totalBytes) : null }));
  } catch {
    /* trend is optional */
  }
  return { size, trend };
}

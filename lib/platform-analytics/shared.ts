// Module 13.2 - pure helpers shared by the BYPASSRLS query module, the cache, the page and the tests. NO database imports here.

export const ANALYTICS_WINDOWS = ["7d", "30d", "90d", "all"] as const;
export type AnalyticsWindow = (typeof ANALYTICS_WINDOWS)[number];
export const DEFAULT_WINDOW: AnalyticsWindow = "30d";
export const WINDOW_LABELS: Record<AnalyticsWindow, string> = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", all: "All time" };

export const LEADERBOARD_METRICS = ["revenue", "orders", "ai"] as const;
export type LeaderboardMetric = (typeof LEADERBOARD_METRICS)[number];
export const LEADERBOARD_LIMIT = 10;
/** Hard clamp on the all-time trend: at most this many monthly buckets are ever returned. */
export const MAX_TREND_MONTHS = 60;

/** Whitelist parse: unknown / hostile input falls back to the default (also what keeps cache keys bounded). */
export function parseWindow(v: unknown): AnalyticsWindow {
  return typeof v === "string" && (ANALYTICS_WINDOWS as readonly string[]).includes(v) ? (v as AnalyticsWindow) : DEFAULT_WINDOW;
}
export function parseMetric(v: unknown): LeaderboardMetric {
  return typeof v === "string" && (LEADERBOARD_METRICS as readonly string[]).includes(v) ? (v as LeaderboardMetric) : "revenue";
}

export const windowDays = (w: AnalyticsWindow): number | null => (w === "all" ? null : w === "7d" ? 7 : w === "30d" ? 30 : 90);

/** Inclusive lower bound in UTC (rolling, now - N days). null = no lower bound (all time). */
export function windowStart(w: AnalyticsWindow, now: Date): Date | null {
  const d = windowDays(w);
  return d === null ? null : new Date(now.getTime() - d * 86_400_000);
}

/** Percent change vs a baseline. A zero (or missing) baseline yields null, never Infinity/NaN. */
export function pctChange(current: number, prior: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(prior) || prior === 0) return null;
  return Math.round(((current - prior) / Math.abs(prior)) * 1000) / 10;
}

export const TIER_RANK = { startup: 1, standard: 2, business: 3 } as const;
export type Tier = keyof typeof TIER_RANK;
/** Upgrade = the tenant moved to a higher tier; downgrade = lower; same/unknown = null. */
export function classifyPlanChange(before: unknown, after: unknown): "upgrade" | "downgrade" | null {
  const b = TIER_RANK[before as Tier];
  const a = TIER_RANK[after as Tier];
  if (!b || !a || a === b) return null;
  return a > b ? "upgrade" : "downgrade";
}

export function formatMinor(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${i === 0 ? v : v.toFixed(1)} ${u[i]}`;
}

export const CACHE_TTL_SECONDS = 60;
export const dashboardCacheKey = (widget: string) => `analytics:dashboard:${widget}`;
export const leaderboardCacheKey = (metric: LeaderboardMetric, window: AnalyticsWindow) => `analytics:leaderboard:${metric}:${window}`;
export const trendCacheKey = (window: AnalyticsWindow) => `analytics:dashboard:trend:${window}`;
export const aiCostPlatformKey = (day: string) => `analytics:ai-cost:platform:${day}`;
export const pgvectorSnapshotKey = (day: string) => `analytics:pgvector:${day}`;

export const DORMANT_LIMITS = { thresholdMin: 1, thresholdMax: 1000, windowMin: 7, windowMax: 365 } as const;

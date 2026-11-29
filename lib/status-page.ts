// Status-page indicator check, per SRS 1.10/Module 4.1's spec: Module 0.13's status-page
// provider was never actually provisioned (no real status.agrosphere.com URL/API exists yet) —
// rather than fake an "Operational" dot that can't reflect real status, this returns null, and
// MarketingFooter renders a plain text link with no dot in that case.
//
// When a real provider exists, implement the check here using Next.js's `fetch` with
// `next: { revalidate: 60 }` (ISR-style caching) so it is NEVER fetched directly on every page
// render — every Marketing Site page load making an uncached outbound call to a third-party
// status API would be a real, avoidable cost/latency concern for data that doesn't need
// sub-minute freshness.
export type StatusIndicator = { operational: boolean } | null;

export async function getStatusIndicator(): Promise<StatusIndicator> {
  const statusApiUrl = process.env.STATUS_PAGE_API_URL;
  if (!statusApiUrl) return null;

  try {
    // 3 s ceiling: this runs during marketing page render, a slow provider must never hold the footer (and the page) up.
    const res = await fetch(statusApiUrl, { next: { revalidate: 60 }, signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { operational?: unknown } | null;
    // Only a real boolean counts. A changed/malformed payload must read as "unknown" (null), never as a fabricated
    // "degraded" (Boolean(undefined) === false) or "operational" state.
    if (typeof data?.operational !== "boolean") return null;
    return { operational: data.operational };
  } catch {
    // A failed/unreachable status check must never break the page it's rendered on — fall back
    // to the plain-link-no-dot state, same as "no provider configured."
    return null;
  }
}

// ---- In-app public status page (Module 13.3 follow-up) ---------------------------------------------------------------
// Built from the Module 14.3 synthetic checks (SyntheticCheckStatus: checkout/chat/diagnose) plus live critical platform
// announcements. Public => no PII: only check names, pass/fail state, timestamps, and the staff-written announcement text.
export const STATUS_CHECKS = ["checkout", "chat", "diagnose"] as const;
export type StatusCheckName = (typeof STATUS_CHECKS)[number];
export type CheckHealth = "operational" | "degraded" | "outage" | "unknown";
export type OverallHealth = "operational" | "degraded" | "outage" | "unknown";
/** A check not run for this long is "unknown" (cron runs every 5 min; 3 missed runs plus slack). */
export const STATUS_STALE_MS = 30 * 60 * 1000;

export interface StatusRow { checkType: string; lastResult: string | null; consecutiveFails: number; lastCheckedAt: Date | null }
export interface StatusAnnouncement { id: string; title: string; body: string; severity?: string }
export interface StatusIncident { severity: string; status: string; title: string; startedAt: string }
export interface PlatformStatus {
  overall: OverallHealth;
  checks: { name: StatusCheckName; health: CheckHealth; lastCheckedAt: string | null }[];
  announcements: StatusAnnouncement[];
  incidents: StatusIncident[];
  generatedAt: string;
}

export function checkHealth(row: StatusRow | undefined, now: Date): CheckHealth {
  if (!row || row.lastResult === null || !row.lastCheckedAt) return "unknown";
  if (now.getTime() - row.lastCheckedAt.getTime() > STATUS_STALE_MS) return "unknown";
  if (row.lastResult === "pass") return "operational";
  return row.consecutiveFails >= 2 ? "outage" : "degraded";
}

/** Pure: worst known state wins; "unknown" only when nothing is known at all (unknown checks never fake an outage). */
export function buildPlatformStatus(rows: StatusRow[], announcements: StatusAnnouncement[], now: Date = new Date(), incidents: StatusIncident[] = []): PlatformStatus {
  const checks = STATUS_CHECKS.map((name) => {
    const row = rows.find((r) => r.checkType === name);
    return { name, health: checkHealth(row, now), lastCheckedAt: row?.lastCheckedAt ? row.lastCheckedAt.toISOString() : null };
  });
  const known = checks.filter((c) => c.health !== "unknown");
  const overall: OverallHealth = known.length === 0 ? "unknown" : known.some((c) => c.health === "outage") ? "outage" : known.some((c) => c.health === "degraded") ? "degraded" : "operational";
  return { overall, checks, announcements, incidents, generatedAt: now.toISOString() };
}

/** Uncached DB read (platform context: both tables are platform-readable only). */
export async function loadPlatformStatus(now: Date = new Date()): Promise<PlatformStatus> {
  const { withPlatformContext } = await import("@/lib/auth-db");
  const { rows, ann, inc } = await withPlatformContext(async (tx) => ({
    rows: await tx.syntheticCheckStatus.findMany({ select: { checkType: true, lastResult: true, consecutiveFails: true, lastCheckedAt: true } }),
    ann: await tx.platformAnnouncement.findMany({
      where: { isActive: true, severity: { in: ["warning", "critical"] }, targetPlan: null, startDate: { lte: now }, endDate: { gt: now } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, title: true, body: true, severity: true },
    }),
    inc: await tx.incident.findMany({ where: { status: { not: "resolved" }, severity: { in: ["sev1", "sev2"] } }, orderBy: { startedAt: "desc" }, take: 5, select: { severity: true, status: true, title: true, startedAt: true } }),
  }));
  return buildPlatformStatus(rows, ann, now, inc.map((i) => ({ ...i, startedAt: i.startedAt.toISOString() })));
}

/** 60 s cache (never hit the DB per request); a DB failure degrades to "unknown", never a 500 on a public page. */
export async function getPlatformStatus(): Promise<PlatformStatus> {
  const { unstable_cache } = await import("next/cache");
  try {
    return await unstable_cache(() => loadPlatformStatus(), ["platform-status-v1"], { revalidate: 60 })();
  } catch {
    return buildPlatformStatus([], []);
  }
}

/** Where the announcement banner's "Status page" link points: the configured external URL, else the in-app /status page on the marketing host. */
export function statusPageHref(env: Record<string, string | undefined> = process.env): string {
  if (env.NEXT_PUBLIC_STATUS_PAGE_URL) return env.NEXT_PUBLIC_STATUS_PAGE_URL;
  const root = env.ROOT_DOMAIN ?? "localhost:3000";
  const base = env.NEXT_PUBLIC_MARKETING_URL || `${env.NODE_ENV === "production" ? "https" : "http"}://${root}`;
  return `${base.replace(/\/+$/, "")}/status`;
}

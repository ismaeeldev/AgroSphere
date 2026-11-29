import { timingSafeEqual } from "node:crypto";
import { getJobHealth, jobStatus, type JobHealthRow } from "@/lib/job-health";
import { PLATFORM_JOBS, maxGapMs } from "@/lib/platform-system";

// F-626: the "is the background-job system alive" answer for an EXTERNAL dead-man monitor (the in-app alert cannot fire when Inngest itself is down).
// Only scheduled jobs count (event-driven ones have no expected cadence). Healthy = every scheduled job ran OK within its expected gap and none is failing.
export function tokenMatches(presented: string | null, expected: string | undefined): boolean {
  if (!expected || expected.length < 24 || !presented) return false;
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface JobsHealthReport { ok: boolean; checkedAt: string; problems: { id: string; status: string; lastOkAt: string | null }[] }

export function buildJobsReport(rows: Record<string, JobHealthRow>, now: number = Date.now()): JobsHealthReport {
  const problems: JobsHealthReport["problems"] = [];
  for (const j of PLATFORM_JOBS) {
    const gap = maxGapMs(j.schedule);
    if (gap === null) continue;
    const row = rows[j.id];
    const status = jobStatus(row, gap, now);
    // A job that has never reported (fresh deploy) is not an outage on its own; failing and stale are.
    if (status === "failing" || status === "stale") problems.push({ id: j.id, status, lastOkAt: row?.lastOkAt?.toISOString() ?? null });
  }
  return { ok: problems.length === 0, checkedAt: new Date(now).toISOString(), problems };
}

export async function jobsReport(): Promise<JobsHealthReport> {
  return buildJobsReport(await getJobHealth());
}

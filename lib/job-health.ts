import { withPlatformContext } from "@/lib/auth-db";

// Audit B: per-function job health, written by the Inngest middleware and read by /super-admin/system. Raw SQL on purpose (table is
// platform-context-only). "Last healthy invocation" = the last handler invocation that returned without throwing; for step functions that
// includes intermediate step invocations, so it proves the function is being scheduled and running, not that a whole run finished.
// Fail-open: recording never throws and never blocks the job (a monitoring write must not fail a billing job).
const OK_THROTTLE_MS = 60_000;
const lastOkWrite = new Map<string, number>();

export const trimError = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).replace(/\s+/g, " ").slice(0, 300);

// F-817: a failing money / lifecycle / retention job must reach a human, not only the Inngest dashboard. The first failure (or one more than ALERT_EVERY_MS after the
// last failure we know of) e-mails the platform staff once; the system page and the bell already show the job as failing in between.
export const ALERT_EVERY_MS = 6 * 3_600_000;
const ALERT_AREAS = new Set(["Billing", "Lifecycle", "Retention"]);
export function shouldAlertJobFailure(functionId: string, previousErrorAt: Date | null, now = Date.now(), jobs: { id: string; area: string }[] = []): boolean {
  const job = jobs.find((j) => functionId === j.id || functionId.endsWith("-" + j.id));
  if (!job || !ALERT_AREAS.has(job.area)) return false;
  return previousErrorAt === null || now - previousErrorAt.getTime() >= ALERT_EVERY_MS;
}

export async function recordJobOutcome(functionId: string, err?: unknown, now = Date.now()): Promise<void> {
  try {
    if (err === undefined) {
      if (now - (lastOkWrite.get(functionId) ?? 0) < OK_THROTTLE_MS) return;
      lastOkWrite.set(functionId, now);
      await withPlatformContext((tx) => tx.$executeRaw`
        INSERT INTO "JobHealth" ("functionId","lastOkAt","okCount") VALUES (${functionId}, now(), 1)
        ON CONFLICT ("functionId") DO UPDATE SET "lastOkAt" = now(), "okCount" = "JobHealth"."okCount" + 1`);
    } else {
      const msg = trimError(err);
      let alertNow = false;
      try {
        const [{ PLATFORM_JOBS }, prev] = await Promise.all([
          import("@/lib/platform-system"),
          withPlatformContext((tx) => tx.$queryRaw<{ lastErrorAt: Date | null }[]>`SELECT "lastErrorAt" FROM "JobHealth" WHERE "functionId" = ${functionId}`),
        ]);
        alertNow = shouldAlertJobFailure(functionId, prev[0]?.lastErrorAt ?? null, now, PLATFORM_JOBS);
      } catch { /* never block the job on the alert decision */ }
      await withPlatformContext((tx) => tx.$executeRaw`
        INSERT INTO "JobHealth" ("functionId","lastErrorAt","lastError","errorCount") VALUES (${functionId}, now(), ${msg}, 1)
        ON CONFLICT ("functionId") DO UPDATE SET "lastErrorAt" = now(), "lastError" = ${msg}, "errorCount" = "JobHealth"."errorCount" + 1`);
      if (alertNow) {
        const { sendIncidentStaffAlert } = await import("@/lib/observability/notify");
        await sendIncidentStaffAlert({ subject: `Background job FAILING: ${functionId}`, lines: [`The scheduled job ${functionId} failed: ${msg}`, "Unpaid tenants may not be suspended, deletions or retention may not run. Check Inngest and /super-admin/system."] }).catch((e) => console.error("[job-health] failure alert not sent:", e instanceof Error ? e.message : e));
      }
    }
  } catch (e) {
    console.error("[job-health] record failed (ignored):", e instanceof Error ? e.message : e);
  }
}

export interface JobHealthRow { functionId: string; lastOkAt: Date | null; lastErrorAt: Date | null; lastError: string | null; okCount: number; errorCount: number }
export async function getJobHealth(): Promise<Record<string, JobHealthRow>> {
  const rows = await withPlatformContext((tx) => tx.$queryRaw<JobHealthRow[]>`SELECT * FROM "JobHealth"`);
  return Object.fromEntries(rows.map((r) => [r.functionId, r]));
}

/** Pure: status of a function given its health row and expected maximum gap (null = event-driven, no staleness expectation). */
export function jobStatus(row: JobHealthRow | undefined, maxGapMs: number | null, now = Date.now()): "never_ran" | "failing" | "stale" | "healthy" {
  if (!row || (!row.lastOkAt && !row.lastErrorAt)) return "never_ran";
  const ok = row.lastOkAt?.getTime() ?? 0;
  const bad = row.lastErrorAt?.getTime() ?? 0;
  if (bad > ok) return "failing";
  if (maxGapMs !== null && now - ok > maxGapMs) return "stale";
  return "healthy";
}

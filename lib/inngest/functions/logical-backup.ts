import { inngest } from "../client";
import { realDeps, runLogicalBackup, type BackupDeps } from "@/lib/backup/run";

// Module 14.6 (SRS 5.12) - daily encrypted logical backup to independent object storage. 02:30 UTC, staggered from the
// 03:00+ jobs. retries: 0 - a failure is recorded + alerted; the next day (or a manual event) is the retry.
// Needs pg_dump on the worker host; if absent the run records a clear failure (see docs/backup-disaster-recovery.md).
/* eslint-disable @typescript-eslint/no-explicit-any -- intentionally loose: tests drive this with a fake step + fake deps */
/** Handler extracted so a fake step + fake deps can drive it in tests (14.6 gap closure). */
export async function logicalBackupHandler(
  { event, step }: { event?: { name?: string } | null; step: { run: (id: string, fn: () => Promise<any>) => Promise<any> } },
  getDeps: () => Promise<BackupDeps> = realDeps,
) {
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const result = await step.run("backup", async () => runLogicalBackup(await getDeps(), event?.name === "backup/run.requested.v1" ? "event" : "cron"));
  // SD-408: fail loudly. The run is already recorded + staff-alerted; throwing makes the Inngest run itself show Failed too.
  if (result?.status === "failed") throw new Error(`logical backup failed: ${result.error ?? "unknown"}`);
  return result;
}

export const logicalBackup = inngest.createFunction(
  { id: "logical-backup", name: "Logical database backup (SRS 5.12)", triggers: [{ cron: "TZ=UTC 30 2 * * *" }, { event: "backup/run.requested.v1" }], concurrency: { limit: 1 }, retries: 0 },
  async ({ event, step }) => logicalBackupHandler({ event, step }),
);

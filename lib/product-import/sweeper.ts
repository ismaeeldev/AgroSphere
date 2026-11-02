import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { inngest } from "@/lib/inngest/client";
import { IMPORT_EVENT_NAME, IMPORT_LIMITS } from "./constants";
import * as db from "./db";

// Module 12.1 - stuck-job sweeper (cron). A queued/processing job with no heartbeat for
// stuckAfterMinutes is re-queued (the engine resumes from the pending rows; event ids are bucketed so
// overlapping sweeps cannot double-enqueue); one silent for stalledFailMinutes is failed with the
// partial counts preserved. Never-started uploads older than abandonedUploadHours are deleted.

export interface SweepDeps {
  tenants: () => Promise<string[]>;
  stale: (tenantId: string, minutes: number) => Promise<{ id: string }[]>;
  abandoned: (tenantId: string, hours: number) => Promise<number>;
  requeue: (tenantId: string, jobId: string, attempt: string) => Promise<void>;
  fail: (tenantId: string, jobId: string) => Promise<void>;
}

export const realSweepDeps: SweepDeps = {
  tenants: async () => (await prisma.tenant.findMany({ where: { status: "active" }, select: { id: true } })).map((t) => t.id),
  stale: (tenantId, minutes) =>
    withTenantContext(tenantId, (tx) =>
      tx.productImportJob.findMany({
        where: { tenantId, status: { in: ["queued", "processing"] }, heartbeatAt: { lt: new Date(Date.now() - minutes * 60_000) } },
        select: { id: true },
      }),
    ),
  abandoned: async (tenantId, hours) =>
    (await withTenantContext(tenantId, (tx) => tx.productImportJob.deleteMany({ where: { tenantId, status: "uploaded", createdAt: { lt: new Date(Date.now() - hours * 3_600_000) } } }))).count,
  requeue: (tenantId, jobId, attempt) => enqueueImport(tenantId, jobId, attempt),
  fail: (tenantId, jobId) => db.failJob(tenantId, jobId, "stalled", "The import stopped responding and was cancelled. Rows already imported are kept; upload the rejected rows again to finish."),
};

export async function enqueueImport(tenantId: string, jobId: string, attempt = "initial") {
  await inngest.send({ name: IMPORT_EVENT_NAME, id: `product-import:${jobId}:${attempt}`, data: { tenantId, jobId } });
}

export async function sweepStuckImports(deps: SweepDeps = realSweepDeps, now = Date.now()) {
  let requeued = 0;
  let failed = 0;
  let discarded = 0;
  for (const tenantId of await deps.tenants()) {
    const dead = new Set((await deps.stale(tenantId, IMPORT_LIMITS.stalledFailMinutes)).map((j) => j.id));
    for (const j of await deps.stale(tenantId, IMPORT_LIMITS.stuckAfterMinutes)) {
      if (dead.has(j.id)) {
        await deps.fail(tenantId, j.id);
        failed++;
      } else {
        await deps.requeue(tenantId, j.id, `sweep:${Math.floor(now / (IMPORT_LIMITS.stuckAfterMinutes * 60_000))}`);
        requeued++;
      }
    }
    discarded += await deps.abandoned(tenantId, IMPORT_LIMITS.abandonedUploadHours);
  }
  return { requeued, failed, discarded };
}

import { prisma } from "@/lib/prisma";
import { STUCK_AFTER_MINUTES, STUCK_FAIL_AFTER_MINUTES } from "./constants";
import { encodeFailure } from "./errors";
import * as db from "./db";
import { enqueueDocumentProcessing } from "./enqueue";

export interface SweepDeps {
  tenants: () => Promise<string[]>;
  stale: (tenantId: string, minutes: number) => Promise<{ id: string }[]>;
  requeue: (tenantId: string, documentId: string, attempt: string) => Promise<void>;
  fail: (tenantId: string, documentId: string, reason: string) => Promise<void>;
}

export const realSweepDeps: SweepDeps = {
  // Tenant has no RLS on id/plan listing here (same call the overdue-reminder job makes); documents are then read per tenant under RLS.
  tenants: async () => (await prisma.tenant.findMany({ where: { plan: "business", status: "active" }, select: { id: true } })).map((t) => t.id),
  stale: db.findStaleProcessing,
  requeue: (t, d, a) => enqueueDocumentProcessing(t, d, a),
  fail: db.markFailed,
};

/**
 * Stuck-document sweeper. A `processing` document whose progress heartbeat is older than
 * STUCK_AFTER_MINUTES is re-queued (the pipeline resumes via lastProcessedStep / NULL embeddings,
 * the event id is bucketed per 15 min so overlapping sweeps cannot double-enqueue); one that has made
 * no progress for STUCK_FAIL_AFTER_MINUTES is failed ("stalled") so the tenant sees Retry.
 */
export async function sweepStuckDocuments(deps: SweepDeps = realSweepDeps, now = Date.now()) {
  let requeued = 0;
  let failed = 0;
  for (const tenantId of await deps.tenants()) {
    const stuckFail = new Set((await deps.stale(tenantId, STUCK_FAIL_AFTER_MINUTES)).map((d) => d.id));
    for (const d of await deps.stale(tenantId, STUCK_AFTER_MINUTES)) {
      if (stuckFail.has(d.id)) {
        await deps.fail(tenantId, d.id, encodeFailure("stalled"));
        failed++;
      } else {
        await deps.requeue(tenantId, d.id, `sweep:${Math.floor(now / (STUCK_AFTER_MINUTES * 60_000))}`);
        requeued++;
      }
    }
  }
  return { requeued, failed };
}

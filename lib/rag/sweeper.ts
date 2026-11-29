import { STUCK_AFTER_MINUTES, STUCK_FAIL_AFTER_MINUTES } from "./constants";
import { encodeFailure } from "./errors";
import * as db from "./db";
import { enqueueDocumentProcessing } from "./enqueue";

export interface SweepDeps {
  /** All tenants, any plan: processing documents without a heartbeat for `minutes` (ids + tenant ids only). */
  stuck?: (minutes: number) => Promise<{ id: string; tenantId: string }[]>;
  /** Legacy per-tenant listing, used only when `stuck` is not supplied (tests). */
  tenants?: () => Promise<string[]>;
  stale?: (tenantId: string, minutes: number) => Promise<{ id: string }[]>;
  requeue: (tenantId: string, documentId: string, attempt: string) => Promise<void>;
  fail: (tenantId: string, documentId: string, reason: string) => Promise<void>;
}

export const realSweepDeps: SweepDeps = {
  // Cross-tenant via the narrow SECURITY DEFINER function rag_list_stuck_documents: a tenant downgraded from Business
  // (or suspended) still has its stuck documents recovered. Each write afterwards runs under that tenant's own context.
  stuck: (m) => db.listStuckDocuments(m),
  requeue: (t, d, a) => enqueueDocumentProcessing(t, d, a),
  fail: db.markFailed,
};

async function listStuck(deps: SweepDeps, minutes: number): Promise<{ id: string; tenantId: string }[]> {
  if (deps.stuck) return deps.stuck(minutes);
  const out: { id: string; tenantId: string }[] = [];
  for (const tenantId of (await deps.tenants?.()) ?? []) for (const d of (await deps.stale?.(tenantId, minutes)) ?? []) out.push({ id: d.id, tenantId });
  return out;
}

/**
 * Stuck-document sweeper. A `processing` document whose progress heartbeat is older than
 * STUCK_AFTER_MINUTES is re-queued (the pipeline resumes via lastProcessedStep / claimed NULL embeddings,
 * the event id is bucketed per 15 min so overlapping sweeps cannot double-enqueue); one that has made
 * no progress for STUCK_FAIL_AFTER_MINUTES is failed ("stalled") so the tenant sees Retry.
 */
export async function sweepStuckDocuments(deps: SweepDeps = realSweepDeps, now = Date.now()) {
  let requeued = 0;
  let failed = 0;
  const stuckFail = new Set((await listStuck(deps, STUCK_FAIL_AFTER_MINUTES)).map((d) => d.id));
  for (const d of await listStuck(deps, STUCK_AFTER_MINUTES)) {
    if (stuckFail.has(d.id)) {
      await deps.fail(d.tenantId, d.id, encodeFailure("stalled"));
      failed++;
    } else {
      await deps.requeue(d.tenantId, d.id, `sweep:${Math.floor(now / (STUCK_AFTER_MINUTES * 60_000))}`);
      requeued++;
    }
  }
  return { requeued, failed };
}

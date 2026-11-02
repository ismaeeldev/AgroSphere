import { inngest } from "@/lib/inngest/client";
import { IMPORT_EVENT_NAME } from "@/lib/product-import/constants";
import * as db from "@/lib/product-import/db";
import { processNextBatch, realDeps } from "@/lib/product-import/engine";
import { sweepStuckImports } from "@/lib/product-import/sweeper";

// Module 12.1 - bulk product import. Every batch is its own step.run (memoized by Inngest); the batch
// itself is idempotent against the database, so a replay or a sweeper re-queue never duplicates rows.
export const productImportJob = inngest.createFunction(
  {
    id: "product-import",
    name: "Products - bulk CSV import",
    triggers: [{ event: IMPORT_EVENT_NAME }],
    retries: 2,
    // One import per tenant at a time (also enforced by a DB partial unique index), 5 platform-wide.
    concurrency: [{ limit: 1, key: "event.data.tenantId" }, { limit: 5 }],
    onFailure: async ({ event }) => {
      const original = (event.data as { event?: { data?: { tenantId?: string; jobId?: string } } }).event?.data;
      if (original?.tenantId && original.jobId) {
        await db.failJob(original.tenantId, original.jobId, "job_crashed", "Something went wrong processing your file.");
      }
    },
  },
  async ({ event, step }) => {
    const { tenantId, jobId } = event.data as { tenantId: string; jobId: string };
    const deps = realDeps();
    let batches = 0;
    for (;;) {
      const r = await step.run(`batch-${batches}`, () => processNextBatch(tenantId, jobId, deps));
      batches++;
      if (r.done || batches > 1000) break;
    }
    await step.run("complete", () => db.completeJob(tenantId, jobId));
    return { batches };
  },
);

export const sweepStuckImportsFn = inngest.createFunction(
  { id: "product-import-sweeper", name: "Products - stuck import sweeper", triggers: [{ cron: "TZ=UTC */10 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("sweep", () => sweepStuckImports()),
);

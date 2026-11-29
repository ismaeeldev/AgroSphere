import { inngest } from "@/lib/inngest/client";
import { DOCUMENT_EVENT_NAME, GLOBAL_PROCESSING_CONCURRENCY, TENANT_PROCESSING_CONCURRENCY } from "@/lib/rag/constants";
import { sweepStuckDocuments } from "@/lib/rag/sweeper";
import { handlePipelineFailure, runDocumentPipeline } from "@/lib/rag/pipeline";
import { recoverOrphanedDocumentDecisions } from "@/lib/moderation/queue";
import { realPipelineDeps } from "@/lib/rag/real-deps";

// Module 11.1 (SRS 3.11.2) - multi-step embedding pipeline. Every batch is its own step.run so
// Inngest memoizes finished batches; lib/rag/pipeline.ts additionally records lastProcessedStep
// so a Retry (new run) resumes at the right phase without re-billing OpenAI.
export const embedDocument = inngest.createFunction(
  {
    id: "embed-document",
    name: "RAG - process uploaded document",
    triggers: [{ event: DOCUMENT_EVENT_NAME }],
    retries: 3,
    // Fair share: at most 2 documents per tenant at once, 10 platform-wide (a bulk upload cannot starve others).
    concurrency: [
      { limit: TENANT_PROCESSING_CONCURRENCY, key: "event.data.tenantId" },
      { limit: GLOBAL_PROCESSING_CONCURRENCY },
    ],
    onFailure: async ({ event, error }) => {
      const original = (event.data as { event?: { data?: { tenantId?: string; documentId?: string } } }).event?.data;
      if (original?.tenantId && original.documentId) {
        await handlePipelineFailure(original.tenantId, original.documentId, error);
      }
    },
  },
  async ({ event, step }) => {
    const { tenantId, documentId } = event.data as { tenantId: string; documentId: string };
    return runDocumentPipeline(
      { run: (id, fn) => step.run(id, fn) as Promise<never> },
      realPipelineDeps,
      { tenantId, documentId },
    );
  },
);

// Re-queues documents stuck in `processing` without progress and fails ones that are hopelessly stalled.
export const sweepStuckDocumentsFn = inngest.createFunction(
  { id: "rag-sweep-stuck-documents", name: "RAG - stuck document sweeper", triggers: [{ cron: "TZ=UTC */10 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const swept = await step.run("sweep", () => sweepStuckDocuments());
    // 11.4: finish moderation decisions interrupted between the item claim and the document update.
    const recovered = await step.run("recover-moderation", () => recoverOrphanedDocumentDecisions());
    return { ...swept, recovered };
  },
);

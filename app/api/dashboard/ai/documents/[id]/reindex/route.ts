import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { markForReindex } from "@/lib/rag/db";
import { EMBEDDING_MODEL } from "@/lib/rag/constants";
import { enqueueDocumentProcessing } from "@/lib/rag/enqueue";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { apiError, guardAiRoute } from "@/lib/rag/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

// AI BYOK R-12 / T-15: re-index a document that was embedded with a different model than the current one. The conditional UPDATE
// (ready + stored model differs) makes a double click or a re-index of a healthy document a 409, never a second run. Chunks are kept,
// only their vectors are cleared; the pipeline resumes at the embedding step.
async function postHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardAiRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const flipped = await markForReindex(guard.tenantId, id, EMBEDDING_MODEL);
  if (!flipped) return apiError(409, "not_reindexable", "This document does not need re-indexing.");
  try {
    await enqueueDocumentProcessing(guard.tenantId, id, `reindex:${Date.now()}`);
  } catch (err) {
    console.error("Could not enqueue document re-index:", (err as Error)?.name);
    return apiError(502, "enqueue_failed", "Could not start re-indexing. Please try again.", true);
  }
  await writeTenantAudit(guard.tenantId, { id: guard.userId, name: guard.actorName }, AUDIT_ACTIONS.AI_DOCUMENT_RETRIED, { type: "TenantDocument", id }, { reindex: true });
  return NextResponse.json({ id, status: "processing" });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

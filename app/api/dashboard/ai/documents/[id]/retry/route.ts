import { encodeFailure } from "@/lib/rag/errors";
import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { markFailed, markProcessingForRetry } from "@/lib/rag/db";
import { enqueueDocumentProcessing } from "@/lib/rag/enqueue";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { apiError, guardAiRoute } from "@/lib/rag/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

// Retry re-enqueues the SAME pipeline for a `failed` document. The failed -> processing flip is a
// conditional UPDATE, so a double click or a retry of a non-failed row is a 409, never a second run.
// The pipeline itself reads lastProcessedStep and resumes after the last completed phase.
async function postHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardAiRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;

  const flipped = await markProcessingForRetry(guard.tenantId, id);
  if (!flipped) return apiError(409, "not_retryable", "Only a failed document can be retried.");
  try {
    await enqueueDocumentProcessing(guard.tenantId, id, `retry:${Date.now()}`);
  } catch (err) {
    console.error("Could not enqueue document retry:", err);
    await markFailed(guard.tenantId, id, encodeFailure("enqueue"));
    return apiError(502, "enqueue_failed", "Could not start processing. Please try again.", true);
  }
  await writeTenantAudit(guard.tenantId, { id: guard.userId, name: guard.actorName }, AUDIT_ACTIONS.AI_DOCUMENT_RETRIED, { type: "TenantDocument", id }, {});
  return NextResponse.json({ id, status: "processing" });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

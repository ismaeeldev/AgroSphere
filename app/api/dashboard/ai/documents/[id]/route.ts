import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { destroyAuthenticated } from "@/lib/cloudinary/signed-delivery";
import { deleteDocumentRow } from "@/lib/rag/db";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { apiError, guardAiRoute } from "@/lib/rag/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";
import { withTenantContext } from "@/lib/auth-db";
import { isDocumentAudience } from "@/lib/rag/audience";
import { writeOutbox } from "@/lib/notifications/outbox";

type Ctx = { params: Promise<{ id: string }> };

// DELETE - removes the document row; DocumentChunk rows go with it via ON DELETE CASCADE in the
// same statement, so the content leaves retrieval immediately (retrieval has no cache).
// Not allowed mid-processing (the pipeline would keep writing chunks for a vanished row).
async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardAiRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;

  const result = await deleteDocumentRow(guard.tenantId, id);
  if (result.kind === "not_found") return apiError(404, "not_found", "Document not found.");
  if (result.kind === "processing") return apiError(409, "document_processing", "Cannot delete while processing.");
  await writeTenantAudit(guard.tenantId, { id: guard.userId, name: guard.actorName }, AUDIT_ACTIONS.AI_DOCUMENT_DELETED, { type: "TenantDocument", id }, {});
  // F-3016: the row is already gone; if Cloudinary did not confirm the file's removal, the outbox retries it (no orphaned confidential file).
  if (!(await destroyAuthenticated(result.fileUrl))) {
    await writeOutbox({ tenantId: guard.tenantId, kind: "asset_destroy", dedupeKey: `asset-destroy:${id}`, payload: { url: result.fileUrl } }).catch((err: unknown) => console.error("[documents] could not queue file removal:", err instanceof Error ? err.name : "error"));
  }
  return NextResponse.json({ deleted: true });
}

// F-2703: PATCH { audience } - owner/admin change who may see answers drawn from a document (customer | staff). Takes effect on the next
// question (retrieval filters on it with no cache).
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardAiRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!isDocumentAudience(body?.audience)) return apiError(400, "audience_required", "Choose customer or staff.");
  const audience = body.audience;
  const updated = await withTenantContext(guard.tenantId, (tx) => tx.tenantDocument.updateMany({ where: { id, tenantId: guard.tenantId }, data: { audience } }));
  if (updated.count === 0) return apiError(404, "not_found", "Document not found.");
  await writeTenantAudit(guard.tenantId, { id: guard.userId, name: guard.actorName }, AUDIT_ACTIONS.AI_DOCUMENT_AUDIENCE_CHANGED, { type: "TenantDocument", id }, { audience });
  return NextResponse.json({ id, audience });
}

export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));
export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));

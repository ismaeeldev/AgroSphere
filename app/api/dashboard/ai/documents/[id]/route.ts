import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { destroyAuthenticated } from "@/lib/cloudinary/signed-delivery";
import { deleteDocumentRow } from "@/lib/rag/db";
import { apiError, guardAiRoute } from "@/lib/rag/route-guard";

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
  await destroyAuthenticated(result.fileUrl); // best effort; the row is already gone
  return NextResponse.json({ deleted: true });
}

export const DELETE = withCsrfCheck(null, deleteHandler);

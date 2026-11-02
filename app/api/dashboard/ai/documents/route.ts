import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { listDocuments } from "@/lib/rag/documents-view";
import { apiError, guardAiRoute } from "@/lib/rag/route-guard";
import { handleDocumentUpload } from "@/lib/rag/upload";
import { mbText, planLimits } from "@/lib/rag/constants";
import { tenantPlan } from "@/lib/rag/db";
import { BodyTooLargeError, readBodyCapped } from "@/lib/rag/read-body";

// Module 11.1 (SRS 3.11.1/3.11.3) - /api/dashboard/ai/documents. tenant_owner/tenant_admin on a
// Business plan only. GET lists the tenant's documents (keyset-paginated; the page polls the first
// page while any row is processing); POST uploads one document into SIGNED/authenticated Cloudinary storage.
export async function GET(req: NextRequest) {
  const guard = await guardAiRoute(req);
  if (!guard.ok) return guard.response;
  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit") ?? 0) || undefined;
  return NextResponse.json(await listDocuments(guard.tenantId, { cursor: url.searchParams.get("cursor"), limit }));
}

const MULTIPART_OVERHEAD = 64 * 1024;

async function postHandler(req: NextRequest) {
  const guard = await guardAiRoute(req);
  if (!guard.ok) return guard.response;

  const maxBytes = planLimits(await tenantPlan(guard.tenantId)).maxBytes;
  // Size is enforced while streaming: Content-Length first, then a running total that cancels the
  // stream at the cap. A multi-GB body is never read into memory.
  let bytes: Uint8Array;
  try {
    bytes = (await readBodyCapped(req, maxBytes + MULTIPART_OVERHEAD)).bytes;
  } catch (err) {
    if (err instanceof BodyTooLargeError) return apiError(413, "file_too_large", `Documents must be ${mbText(maxBytes)} or smaller on your plan.`);
    return apiError(400, "invalid_input", "Invalid upload.");
  }
  let form: FormData;
  try {
    form = await new Response(bytes as BodyInit, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
  } catch {
    return apiError(400, "invalid_input", "Invalid upload.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return apiError(400, "invalid_input", "No file provided.");

  const out = await handleDocumentUpload({
    tenantId: guard.tenantId,
    userId: guard.userId,
    fileName: file.name,
    mime: file.type,
    bytes: Buffer.from(await file.arrayBuffer()),
  });
  return NextResponse.json(out.body, { status: out.status });
}

export const POST = withCsrfCheck(null, postHandler);

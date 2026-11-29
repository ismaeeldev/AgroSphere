import { NextRequest, NextResponse } from "next/server";
import { signedDeliveryUrl } from "@/lib/cloudinary/signed-delivery";
import { getDocument } from "@/lib/rag/db";
import { apiError, guardAiRoute } from "@/lib/rag/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

// The stored URL is authenticated-type (unusable on its own). This route is the ONLY way staff view
// the original: after the role/plan/tenant guards it mints a 5 minute signed URL and redirects.
async function GETImpl(req: NextRequest, { params }: Ctx) {
  const guard = await guardAiRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const doc = await getDocument(guard.tenantId, id);
  if (!doc) return apiError(404, "not_found", "Document not found.");
  try {
    const res = NextResponse.redirect(signedDeliveryUrl(doc.fileUrl, { expiresInSeconds: 300 }), 302);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch {
    return apiError(500, "internal_error", "Could not prepare the file.");
  }
}

export const GET = withErrorHandling(GETImpl);

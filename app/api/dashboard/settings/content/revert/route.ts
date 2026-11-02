import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { revertToRevision } from "@/lib/cms/content-service";
import { getSectionSpec, isPageKey } from "@/lib/cms/shared";

// POST - Revert: copies an old published revision into a NEW pending draft (never republishes the old row).
async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (
    !body ||
    !isPageKey(body.pageKey) ||
    typeof body.sectionKey !== "string" ||
    typeof body.revisionId !== "string" ||
    !getSectionSpec(body.pageKey, body.sectionKey)
  ) {
    return cmsApiError(400, "invalid_input", "Unknown page, section or revision.");
  }
  const result = await revertToRevision(guard.tenantId, body.pageKey, body.sectionKey, body.revisionId);
  if (result.kind === "not_found") return cmsApiError(404, "not_found", "That revision no longer exists.");
  return NextResponse.json({ draft: result.version });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, post);

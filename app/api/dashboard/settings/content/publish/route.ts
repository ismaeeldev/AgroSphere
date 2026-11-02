import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { publishDraft } from "@/lib/cms/content-service";
import { getSectionSpec, isPageKey } from "@/lib/cms/shared";

// POST - Publish the section's pending draft (supersedes the live row; re-reads the CURRENT order).
async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isPageKey(body.pageKey) || typeof body.sectionKey !== "string" || !getSectionSpec(body.pageKey, body.sectionKey)) {
    return cmsApiError(400, "invalid_input", "Unknown page or section.");
  }
  const result = await publishDraft(guard.tenantId, body.pageKey, body.sectionKey);
  if (result.kind === "no_draft") return cmsApiError(409, "no_draft", "There is no draft to publish for this section.");
  if (result.kind === "conflict") return cmsApiError(409, "publish_conflict", "This section changed while publishing. Reload and try again.");
  return NextResponse.json({ live: result.version });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, post);

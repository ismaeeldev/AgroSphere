import { NextRequest, NextResponse } from "next/server";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { loadPageEditor } from "@/lib/cms/content-service";
import { isPageKey } from "@/lib/cms/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/settings/content?page=home - the page's sections with live / draft / history.
async function GETImpl(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const page = req.nextUrl.searchParams.get("page") ?? "home";
  if (!isPageKey(page)) return cmsApiError(400, "invalid_input", "Unknown page.");
  return NextResponse.json(await loadPageEditor(guard.tenantId, page));
}

export const GET = withErrorHandling(GETImpl);

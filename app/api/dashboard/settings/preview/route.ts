import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { PREVIEW_COOKIE_NAME, PREVIEW_COOKIE_OPTIONS, signPreviewToken } from "@/lib/cms/preview-token";
import { PAGE_ROUTES, isPageKey } from "@/lib/cms/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST - issues the preview-mode cookie (agrosphere_preview_token) for the CALLER'S tenant only, and
// returns the storefront URL to open in a new tab. Only authenticated CMS staff reach this handler.
async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const pageKey = body?.pageKey ?? "home";
  if (!isPageKey(pageKey)) return cmsApiError(400, "invalid_input", "Unknown page.");
  const res = NextResponse.json({ url: PAGE_ROUTES[pageKey] });
  res.cookies.set(PREVIEW_COOKIE_NAME, signPreviewToken(guard.tenantId), PREVIEW_COOKIE_OPTIONS);
  return res;
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));

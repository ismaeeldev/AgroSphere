import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { listPageConfigs, parseSeoInput, saveSeo } from "@/lib/cms/theme-service";
import { isPageKey } from "@/lib/cms/shared";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";
import { StaleEditError, STALE_EDIT_MESSAGE } from "@/lib/cms/concurrency";

// SRS 3.10.4 - writes metaTitle / metaDescription / ogImage to the SAME PageConfig row the visibility toggles use.
async function GETImpl(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json({ pages: await listPageConfigs(guard.tenantId) });
}

async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isPageKey(body.pageKey)) return cmsApiError(400, "invalid_input", "Unknown page.");
  const parsed = parseSeoInput(body, guard.tenantId);
  if (!parsed.ok) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: parsed.errors });
  let dto: Awaited<ReturnType<typeof saveSeo>>;
  try {
    dto = await saveSeo(guard.tenantId, body.pageKey, { metaTitle: parsed.metaTitle, metaDescription: parsed.metaDescription, ogImage: parsed.ogImage }, body.expectedVersion);
  } catch (err) {
    if (err instanceof StaleEditError) return cmsApiError(409, "stale_edit", STALE_EDIT_MESSAGE);
    throw err;
  }
  await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.STOREFRONT_PAGE_SEO_UPDATED, "PageConfig", body.pageKey, { pageKey: body.pageKey });
  return NextResponse.json({ page: dto });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, put));

export const GET = withErrorHandling(GETImpl);

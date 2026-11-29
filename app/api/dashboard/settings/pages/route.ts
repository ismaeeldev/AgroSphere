import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { listPageConfigs, setPageEnabled } from "@/lib/cms/theme-service";
import { TOGGLEABLE_PAGE_KEYS } from "@/lib/cms/shared";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// SRS 3.10.3 - exactly the 4 optional pages are toggleable; a core commerce pageKey is rejected (400).
async function GETImpl(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const all = await listPageConfigs(guard.tenantId);
  return NextResponse.json({ pages: all.filter((p) => (TOGGLEABLE_PAGE_KEYS as readonly string[]).includes(p.pageKey)) });
}

async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.pageKey !== "string" || typeof body.isEnabled !== "boolean") return cmsApiError(400, "invalid_input", "Invalid payload.");
  const dto = await setPageEnabled(guard.tenantId, body.pageKey, body.isEnabled);
  if (!dto) return cmsApiError(400, "page_not_toggleable", "That page cannot be switched off.");
  await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.STOREFRONT_PAGE_VISIBILITY_UPDATED, "PageConfig", body.pageKey, { pageKey: body.pageKey, isEnabled: body.isEnabled });
  return NextResponse.json({ page: dto });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, put));

export const GET = withErrorHandling(GETImpl);

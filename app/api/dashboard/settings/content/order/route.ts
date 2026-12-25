import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { reorderSections } from "@/lib/cms/content-service";
import { isPageKey } from "@/lib/cms/shared";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { checkLegacyContentRateLimit } from "@/lib/cms/legacy-rate-limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// PUT - drag-reorder. IMMEDIATE (no publish step): the live AND draft rows of every section are
// updated in one transaction.
async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const limited = await checkLegacyContentRateLimit("order", guard.tenantId, guard.userId);
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isPageKey(body.pageKey) || !Array.isArray(body.order) || !body.order.every((k) => typeof k === "string")) {
    return cmsApiError(400, "invalid_input", "Invalid order.");
  }
  const result = await reorderSections(guard.tenantId, body.pageKey, body.order as string[]);
  if (result.kind === "invalid_set") return cmsApiError(400, "invalid_input", "The order must list every section of the page exactly once.");
  if (result.kind === "sections_not_published") {
    return cmsApiError(409, "sections_not_published", "Publish content for every section before reordering this page.", { missing: result.missing });
  }
  await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.STOREFRONT_SECTIONS_REORDERED, "PageConfig", body.pageKey, { pageKey: body.pageKey });
  return NextResponse.json({ ok: true });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, put));

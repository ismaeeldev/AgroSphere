import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { publishDraft } from "@/lib/cms/content-service";
import { getSectionSpec, isPageKeyOrGlobal, publishNeedsOwnerOrAdmin } from "@/lib/cms/shared";
import { checkLegacyContentRateLimit } from "@/lib/cms/legacy-rate-limit";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST - Publish the section's pending draft (supersedes the live row; re-reads the CURRENT order).
async function post(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const limited = await checkLegacyContentRateLimit("publish", guard.tenantId, guard.userId);
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  // checked BEFORE section validation so a content_manager gets 403 (not a revealing 400) for every Kind C page, with or without sections
  // 17.14 M1 (17.17 s9.10): Kind C pages need owner/admin to publish or revert, exactly like publish-page / restore-revision.
  if (body && isPageKeyOrGlobal(body.pageKey) && publishNeedsOwnerOrAdmin(body.pageKey, false)) {
    const strict = await guardCmsRoute(req, ["tenant_owner", "tenant_admin"]);
    if (!strict.ok) return strict.response;
  }
  if (!body || !isPageKeyOrGlobal(body.pageKey) || typeof body.sectionKey !== "string" || !getSectionSpec(body.pageKey, body.sectionKey)) {
    return cmsApiError(400, "invalid_input", "Unknown page or section.");
  }
  const result = await publishDraft(guard.tenantId, body.pageKey, body.sectionKey);
  if (result.kind === "no_draft") return cmsApiError(409, "no_draft", "There is no draft to publish for this section.");
  if (result.kind === "conflict") return cmsApiError(409, "publish_conflict", "This section changed while publishing. Reload and try again.");
  await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.STOREFRONT_SECTION_PUBLISHED, "SectionContent", `${body.pageKey}:${body.sectionKey}`, { pageKey: body.pageKey, sectionKey: body.sectionKey });
  return NextResponse.json({ live: result.version });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));

import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute, recordSettingsAudit } from "@/lib/cms/route-guard";
import { saveDraft } from "@/lib/cms/content-service";
import { getSectionSpec, isPageKeyOrGlobal, parseSectionInput } from "@/lib/cms/shared";
import { SECTION_ICON_NAMES } from "@/components/storefront/sections/section-icons";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { checkLegacyContentRateLimit } from "@/lib/cms/legacy-rate-limit";
import { withErrorHandling } from "@/lib/with-error-handling";
import { StaleEditError, STALE_EDIT_MESSAGE } from "@/lib/cms/concurrency";

// PUT - Save Draft. Writes/updates the section's single PENDING row (publishedAt NULL, revisionOf ->
// the live row). The live row is never touched, so the storefront keeps showing the old content.
async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const limited = await checkLegacyContentRateLimit("section", guard.tenantId, guard.userId);
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isPageKeyOrGlobal(body.pageKey) || typeof body.sectionKey !== "string") return cmsApiError(400, "invalid_input", "Unknown page or section.");
  const spec = getSectionSpec(body.pageKey, body.sectionKey);
  if (!spec) return cmsApiError(400, "invalid_input", "Unknown section.");
  const parsed = parseSectionInput(spec, body, SECTION_ICON_NAMES, guard.tenantId);
  if (!parsed.ok) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: parsed.errors });
  let draft: Awaited<ReturnType<typeof saveDraft>>;
  try {
    draft = await saveDraft(
      guard.tenantId,
      body.pageKey,
      spec.key,
      {
        headline: parsed.headline,
        subheadline: parsed.subheadline,
        body: parsed.body,
        imageUrl: parsed.imageUrl,
        imageAlt: parsed.imageAlt,
        blockType: parsed.blockType,
        variant: parsed.variant,
        label: parsed.label,
        style: parsed.style,
        deviceVisibility: parsed.deviceVisibility,
      },
      body.expectedVersion,
      body.expectedContentVersion
    );
  } catch (err) {
    if (err instanceof StaleEditError) return cmsApiError(409, "stale_edit", STALE_EDIT_MESSAGE);
    throw err;
  }
  await recordSettingsAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.STOREFRONT_SECTION_DRAFT_SAVED, "SectionContent", `${body.pageKey}:${spec.key}`, { pageKey: body.pageKey, sectionKey: spec.key });
  return NextResponse.json({ draft });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, put));

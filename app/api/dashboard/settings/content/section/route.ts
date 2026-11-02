import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { saveDraft } from "@/lib/cms/content-service";
import { getSectionSpec, isPageKey, parseSectionInput } from "@/lib/cms/shared";
import { SECTION_ICON_NAMES } from "@/components/storefront/sections/section-icons";

// PUT - Save Draft. Writes/updates the section's single PENDING row (publishedAt NULL, revisionOf ->
// the live row). The live row is never touched, so the storefront keeps showing the old content.
async function put(req: NextRequest) {
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return guard.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isPageKey(body.pageKey) || typeof body.sectionKey !== "string") return cmsApiError(400, "invalid_input", "Unknown page or section.");
  const spec = getSectionSpec(body.pageKey, body.sectionKey);
  if (!spec) return cmsApiError(400, "invalid_input", "Unknown section.");
  const parsed = parseSectionInput(spec, body, SECTION_ICON_NAMES);
  if (!parsed.ok) return cmsApiError(400, "validation_error", "Some fields are invalid.", { fields: parsed.errors });
  const draft = await saveDraft(guard.tenantId, body.pageKey, spec.key, {
    headline: parsed.headline,
    subheadline: parsed.subheadline,
    body: parsed.body,
    imageUrl: parsed.imageUrl,
  });
  return NextResponse.json({ draft });
}

export const PUT = withCsrfCheck(tenantSubdomainFromRequest, put);

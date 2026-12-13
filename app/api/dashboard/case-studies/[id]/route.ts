import { NextRequest, NextResponse } from "next/server";
import { StaleEditError, STALE_EDIT_MESSAGE } from "@/lib/cms/concurrency";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { CASE_STUDY_INCLUDE, caseStudyApiError, guardCaseStudiesRoute, toDetailDTO } from "@/lib/case-studies/route-guard";
import { deleteCaseStudy, updateCaseStudy } from "@/lib/case-studies/service";
import { parseCaseStudyInput } from "@/lib/case-studies/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

async function GETImpl(req: NextRequest, { params }: Ctx) {
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const row = await withTenantContext(guard.tenantId, (tx) =>
    tx.caseStudy.findFirst({ where: { id, tenantId: guard.tenantId }, include: CASE_STUDY_INCLUDE })
  );
  if (!row) return caseStudyApiError(404, "not_found", "Case study not found.");
  return NextResponse.json({ caseStudy: toDetailDTO(row) });
}

// PATCH - edit content fields only. Visibility changes are NOT possible here (isPublished /
// publishedAt are rejected as unknown keys); use POST /[id]/publish and /[id]/unpublish.
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { id } = await params;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return caseStudyApiError(400, "validation_error", "Invalid request.");

  const { expectedVersion, ...fields } = body; // the version token is not a case-study field
  const parsed = parseCaseStudyInput(fields, tenantId, false);
  if (!parsed.ok) return caseStudyApiError(400, "validation_error", parsed.message, { field: parsed.field });

  let result: Awaited<ReturnType<typeof updateCaseStudy>>;
  try {
    result = await updateCaseStudy(tenantId, actor, id, parsed.data, expectedVersion);
  } catch (err) {
    if (err instanceof StaleEditError) return caseStudyApiError(409, "stale_edit", STALE_EDIT_MESSAGE);
    throw err;
  }
  if (result.kind === "not_found") return caseStudyApiError(404, "not_found", "Case study not found.");
  if (result.kind === "invalid_product") return caseStudyApiError(400, "validation_error", result.message, { field: "productId" });
  if (result.kind === "published_requires_content") {
    return caseStudyApiError(400, "published_requires_content", result.message, { field: result.field });
  }
  return NextResponse.json({ caseStudy: toDetailDTO(result.row) });
}

// DELETE - hard delete, ONLY for a case study that has NEVER been published (publishedAt IS NULL).
// Anything that was ever live is permanently un-deletable regardless of its current isPublished;
// there is intentionally no override.
async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const result = await deleteCaseStudy(guard.tenantId, guard.actor, id);
  if (result.kind === "not_found") return caseStudyApiError(404, "not_found", "Case study not found.");
  if (result.kind === "ever_published") {
    return caseStudyApiError(409, "case_study_ever_published", "Published case studies cannot be permanently deleted — unpublish instead.");
  }
  return NextResponse.json({ deleted: true });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));

export const GET = withErrorHandling(GETImpl);

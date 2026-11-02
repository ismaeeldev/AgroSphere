import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { CASE_STUDY_INCLUDE, caseStudyApiError, guardCaseStudiesRoute, toDetailDTO, toRowDTO } from "@/lib/case-studies/route-guard";
import { createCaseStudy } from "@/lib/case-studies/service";
import { parseCaseStudyInput } from "@/lib/case-studies/shared";

// GET - this tenant's case studies (drafts and published), newest first.
export async function GET(req: NextRequest) {
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.caseStudy.findMany({ where: { tenantId }, include: CASE_STUDY_INCLUDE, orderBy: { createdAt: "desc" } })
  );
  return NextResponse.json({ caseStudies: rows.map(toRowDTO) });
}

// POST - create a DRAFT. isPublished / publishedAt are not accepted from the body (400); publishing
// is the dedicated /[id]/publish action. A draft may be incomplete: only crop + location (the list
// title) are required to save.
async function postHandler(req: NextRequest) {
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return caseStudyApiError(400, "validation_error", "Invalid request.");

  const parsed = parseCaseStudyInput(body, tenantId, true);
  if (!parsed.ok) return caseStudyApiError(400, "validation_error", parsed.message, { field: parsed.field });

  const result = await createCaseStudy(tenantId, actor, parsed.data);
  if (result.kind === "invalid_product") return caseStudyApiError(400, "validation_error", result.message, { field: "productId" });
  return NextResponse.json({ caseStudy: toDetailDTO(result.row) }, { status: 201 });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, postHandler);

import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { caseStudyApiError, guardCaseStudiesRoute, toDetailDTO } from "@/lib/case-studies/route-guard";
import { publishCaseStudy } from "@/lib/case-studies/service";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST - make a case study live. Validates the PERSISTED row (never client-supplied content):
// yieldIncrease + both images must be present, else 400 naming the missing field(s).
async function handler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const result = await publishCaseStudy(guard.tenantId, guard.actor, id);
  if (result.kind === "not_found") return caseStudyApiError(404, "not_found", "Case study not found.");
  if (result.kind === "missing_fields") {
    return caseStudyApiError(400, "publish_requirements_missing", result.message, { field: result.field, missing: result.missing });
  }
  return NextResponse.json({ caseStudy: toDetailDTO(result.row) });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

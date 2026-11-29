import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { caseStudyApiError, guardCaseStudiesRoute, toDetailDTO } from "@/lib/case-studies/route-guard";
import { unpublishCaseStudy } from "@/lib/case-studies/service";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST - hide a case study. Reversible; publishedAt is left exactly as it was.
async function handler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const result = await unpublishCaseStudy(guard.tenantId, guard.actor, id);
  if (result.kind === "not_found") return caseStudyApiError(404, "not_found", "Case study not found.");
  return NextResponse.json({ caseStudy: toDetailDTO(result.row) });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

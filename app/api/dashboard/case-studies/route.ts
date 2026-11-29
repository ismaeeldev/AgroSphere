import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { pageMeta, parseListParams, likeLiteral } from "@/lib/dashboard-list-params";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { CASE_STUDY_INCLUDE, caseStudyApiError, guardCaseStudiesRoute, toDetailDTO, toRowDTO } from "@/lib/case-studies/route-guard";
import { createCaseStudy } from "@/lib/case-studies/service";
import { parseCaseStudyInput } from "@/lib/case-studies/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

const CASE_STUDY_SORTS = ["crop", "location", "status", "createdAt"] as const;
const CASE_STUDY_STATUSES = ["published", "draft"] as const;

// GET - this tenant's case studies (drafts and published), newest first.
// Optional numbered pages: ?page=&pageSize=&q=&status=published|draft&sort=crop|location|status|createdAt&dir=asc|desc
// (pageSize capped at 100; q matches crop or location). Without page/pageSize the legacy response (all rows, capped at
// 500) is unchanged; with them it also carries { page, pageSize, total, pageCount } and `caseStudies` is the page slice.
async function GETImpl(req: NextRequest) {
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const lp = parseListParams(req.nextUrl.searchParams, { sorts: CASE_STUDY_SORTS, statuses: CASE_STUDY_STATUSES, defaultSort: "createdAt", defaultDir: "desc" });
  if (lp.paginated) {
    const where: Prisma.CaseStudyWhereInput = {
      tenantId,
      ...(lp.status ? { isPublished: lp.status === "published" } : {}),
      ...(lp.q ? { OR: [{ crop: { contains: likeLiteral(lp.q), mode: "insensitive" } }, { location: { contains: likeLiteral(lp.q), mode: "insensitive" } }] } : {}),
    };
    const key = lp.sort === "status" ? "isPublished" : (lp.sort ?? "createdAt");
    const orderBy: Prisma.CaseStudyOrderByWithRelationInput[] = [{ [key]: lp.dir } as Prisma.CaseStudyOrderByWithRelationInput, { id: "desc" }];
    const { rows, meta } = await withTenantContext(tenantId, async (tx) => {
      const total = await tx.caseStudy.count({ where });
      const meta = pageMeta(total, lp.page, lp.pageSize);
      const rows = await tx.caseStudy.findMany({ where, include: CASE_STUDY_INCLUDE, orderBy, skip: (meta.page - 1) * meta.pageSize, take: meta.pageSize });
      return { rows, meta };
    });
    return NextResponse.json({ caseStudies: rows.map(toRowDTO), ...meta });
  }
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.caseStudy.findMany({ where: { tenantId }, include: CASE_STUDY_INCLUDE, orderBy: { createdAt: "desc" }, take: 500 })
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

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

export const GET = withErrorHandling(GETImpl);

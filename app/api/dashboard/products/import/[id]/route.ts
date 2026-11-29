import { NextRequest, NextResponse } from "next/server";
import { tenantSubdomainFromRequest, withCsrfCheck } from "@/lib/csrf";
import * as db from "@/lib/product-import/db";
import { suggestMapping, missingRequired } from "@/lib/product-import/mapping";
import { apiError, guardImportRoute } from "@/lib/product-import/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

// Module 12.1 - job status (polled by the Processing step; also the resume path after navigation).
async function GETImpl(req: NextRequest, { params }: Ctx) {
  const g = await guardImportRoute(req);
  if (!g.ok) return g.response;
  const { id } = await params;
  const job = await db.getJob(g.tenantId, id);
  if (!job) return apiError(404, "not_found", "Import not found.");
  const dto = db.toJobDto(job);
  if (job.status === "uploaded") {
    const mapping = suggestMapping(dto.headers);
    return NextResponse.json({ job: dto, preview: await db.previewRows(g.tenantId, id, 10), suggestedMapping: mapping, missingRequired: missingRequired(mapping) });
  }
  return NextResponse.json({ job: dto });
}

async function deleteHandler(req: NextRequest, ctx: unknown) {
  const g = await guardImportRoute(req);
  if (!g.ok) return g.response;
  const { id } = await (ctx as Ctx).params;
  if (!(await db.getJob(g.tenantId, id))) return apiError(404, "not_found", "Import not found.");
  const ok = await db.discardUploadedJob(g.tenantId, id);
  if (!ok) return apiError(409, "not_discardable", "Only an import that has not started yet can be discarded.");
  return NextResponse.json({ ok: true });
}

export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));

export const GET = withErrorHandling(GETImpl);

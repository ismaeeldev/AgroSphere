import { NextRequest, NextResponse } from "next/server";
import { tenantSubdomainFromRequest, withCsrfCheck } from "@/lib/csrf";
import { IMPORT_LIMITS } from "@/lib/product-import/constants";
import * as db from "@/lib/product-import/db";
import { apiError, guardImportRoute } from "@/lib/product-import/route-guard";
import { handleImportUpload } from "@/lib/product-import/upload-handler";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 12.1 - GET: the tenant's most recent import job (so the wizard can resume after the tab was
// closed). POST: raw CSV body upload (header x-file-name), parsed while streaming with a hard cap.
async function GETImpl(req: NextRequest) {
  const g = await guardImportRoute(req);
  if (!g.ok) return g.response;
  const job = await db.getLatestJob(g.tenantId);
  const limits = { maxFileBytes: IMPORT_LIMITS.maxFileBytes, maxRows: IMPORT_LIMITS.maxRows };
  return NextResponse.json({ job: job ? db.toJobDto(job) : null, limits });
}

async function postHandler(req: NextRequest) {
  const g = await guardImportRoute(req);
  if (!g.ok) return g.response;
  let fileName = "products.csv";
  try {
    fileName = decodeURIComponent(req.headers.get("x-file-name") ?? "") || fileName;
  } catch {
    /* keep default */
  }
  const len = Number(req.headers.get("content-length") ?? NaN);
  try {
    const out = await handleImportUpload({
      tenantId: g.tenantId,
      userId: g.userId,
      body: req.body,
      contentLength: Number.isFinite(len) ? len : undefined,
      fileName,
    });
    return NextResponse.json(out.body, { status: out.status });
  } catch (err) {
    if (err instanceof db.ActiveImportError) return apiError(409, "import_in_progress", "An import is already running for your store.");
    throw err;
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

export const GET = withErrorHandling(GETImpl);

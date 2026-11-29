import { NextRequest, NextResponse } from "next/server";
import { tenantSubdomainFromRequest, withCsrfCheck } from "@/lib/csrf";
import * as db from "@/lib/product-import/db";
import { missingRequired, parseMapping } from "@/lib/product-import/mapping";
import { COLUMN_LABELS } from "@/lib/product-import/constants";
import { apiError, guardImportRoute } from "@/lib/product-import/route-guard";
import { enqueueImport } from "@/lib/product-import/sweeper";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 12.1 - confirm the mapping and queue the Inngest job. Returns immediately (never waits for rows).
async function handler(req: NextRequest, ctx: unknown) {
  const g = await guardImportRoute(req);
  if (!g.ok) return g.response;
  const { id } = await (ctx as { params: Promise<{ id: string }> }).params;
  const job = await db.getJob(g.tenantId, id);
  if (!job) return apiError(404, "not_found", "Import not found.");
  if (job.status !== "uploaded") return apiError(409, "already_started", "This import has already been started.");
  const body = (await req.json().catch(() => null)) as { mapping?: unknown } | null;
  const mapping = parseMapping(body?.mapping, (job.headers as string[]).length);
  if (!mapping) return apiError(400, "invalid_mapping", "The column mapping is not valid.");
  const missing = missingRequired(mapping);
  if (missing.length) {
    return apiError(400, "missing_required_columns", `Map a column for: ${missing.map((m) => COLUMN_LABELS[m]).join(", ")}.`, false, { missing });
  }
  try {
    // SD-214: opt-in update-existing-by-SKU, stored with the mapping (default create-only).
    const updateExisting = (body as { updateExisting?: unknown } | null)?.updateExisting === true;
    // F-2109: stock is overwritten only when the store also opts in (default: the live stock is kept).
    const updateStock = updateExisting && (body as { updateStock?: unknown } | null)?.updateStock === true;
    const stored = updateExisting ? ({ ...mapping, __updateExisting: true, ...(updateStock ? { __updateStock: true } : {}) } as unknown as typeof mapping) : mapping;
    const queued = await db.queueJob(g.tenantId, id, stored, { id: g.userId, name: g.userName });
    if (!queued) return apiError(409, "already_started", "This import has already been started.");
    try {
      await enqueueImport(g.tenantId, id);
    } catch {
      await db.unqueueJob(g.tenantId, id); // back to the preview step so a retry is possible
      return apiError(503, "enqueue_failed", "The import could not be started. Please try again.", true);
    }
    return NextResponse.json({ job: db.toJobDto(queued) }, { status: 202 });
  } catch (err) {
    if (err instanceof db.ActiveImportError) return apiError(409, "import_in_progress", "An import is already running for your store.");
    throw err;
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

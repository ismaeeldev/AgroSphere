import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import * as db from "@/lib/product-import/db";
import { missingRequired, parseMapping } from "@/lib/product-import/mapping";
import { COLUMN_LABELS } from "@/lib/product-import/constants";
import { apiError, guardImportRoute } from "@/lib/product-import/route-guard";
import { enqueueImport } from "@/lib/product-import/sweeper";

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
    const queued = await db.queueJob(g.tenantId, id, mapping, { id: g.userId, name: g.userName });
    if (!queued) return apiError(409, "already_started", "This import has already been started.");
    try {
      await enqueueImport(g.tenantId, id);
    } catch {
      await db.failJob(g.tenantId, id, "enqueue_failed", "The import could not be started. Please try again.");
      return apiError(503, "enqueue_failed", "The import could not be started. Please try again.", true);
    }
    return NextResponse.json({ job: db.toJobDto(queued) }, { status: 202 });
  } catch (err) {
    if (err instanceof db.ActiveImportError) return apiError(409, "import_in_progress", "An import is already running for your store.");
    throw err;
  }
}

export const POST = withCsrfCheck(null, handler);

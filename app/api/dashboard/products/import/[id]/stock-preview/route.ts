import { NextRequest, NextResponse } from "next/server";
import { tenantSubdomainFromRequest, withCsrfCheck } from "@/lib/csrf";
import * as db from "@/lib/product-import/db";
import { parseMapping } from "@/lib/product-import/mapping";
import { buildStockPreview } from "@/lib/product-import/stock-preview";
import { apiError, guardImportRoute } from "@/lib/product-import/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

// F-3622: read-only preview of the stock changes an "update existing by SKU" import would make. Writes nothing.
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
  const preview = await buildStockPreview(g.tenantId, id, mapping);
  return NextResponse.json({ ...preview, changes: preview.changes.slice(0, 200), truncated: preview.changes.length > 200 });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

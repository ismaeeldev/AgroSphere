import { NextRequest } from "next/server";
import { rejectedCsvStream } from "@/lib/product-import/csv-out";
import * as db from "@/lib/product-import/db";
import { apiError, guardImportRoute } from "@/lib/product-import/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

// Module 12.1 - rejected-rows CSV: original columns + failureReason, streamed by keyset pages.
async function GETImpl(req: NextRequest, { params }: Ctx) {
  const g = await guardImportRoute(req);
  if (!g.ok) return g.response;
  const { id } = await params;
  const job = await db.getJob(g.tenantId, id);
  if (!job) return apiError(404, "not_found", "Import not found.");
  return new Response(rejectedCsvStream(g.tenantId, id, job.headers as string[]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="rejected-rows.csv"', "Cache-Control": "no-store" },
  });
}

export const GET = withErrorHandling(GETImpl);

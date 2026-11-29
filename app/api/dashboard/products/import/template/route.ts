import { NextRequest } from "next/server";
import { templateCsv } from "@/lib/product-import/csv-out";
import { guardImportRoute } from "@/lib/product-import/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

async function GETImpl(req: NextRequest) {
  const g = await guardImportRoute(req);
  if (!g.ok) return g.response;
  return new Response(templateCsv(), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="products-template.csv"', "Cache-Control": "no-store" },
  });
}

export const GET = withErrorHandling(GETImpl);

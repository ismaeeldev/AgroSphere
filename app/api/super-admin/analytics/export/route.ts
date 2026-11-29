import { NextResponse } from "next/server";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { generateCsv } from "@/lib/csv";
import { CSV_HEAD, comparisonCsvRows, loadComparison, parseCompare, parsePreset } from "@/lib/platform-analytics/compare";
import { withErrorHandling } from "@/lib/with-error-handling";

// CSV of exactly what the overview comparison section shows (same loader, same rounding). Owner or staff, GET only.
export const dynamic = "force-dynamic";
async function GETImpl(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: "forbidden", message: "Cross-site requests are not allowed.", retryable: false }, { status: 403 });
  try {
    await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
  } catch (e) {
    const res = guardErrorToResponse(e);
    if (res) return res as NextResponse;
    throw e;
  }
  const sp = new URL(req.url).searchParams;
  const c = await loadComparison(parsePreset(sp.get("range")), parseCompare(sp.get("cmp")));
  const csv = generateCsv(comparisonCsvRows(c), CSV_HEAD.map((h, i) => ({ header: h, value: (r: string[]) => r[i] })));
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=\"platform-analytics.csv\"", "Cache-Control": "no-store" } });
}
export const GET = withErrorHandling(GETImpl);

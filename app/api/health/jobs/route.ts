import { NextRequest } from "next/server";
import { withErrorHandling } from "@/lib/with-error-handling";
import { jobsReport, tokenMatches } from "@/lib/health-jobs";

// F-626: protected job-health probe for an external dead-man monitor. Bearer HEALTH_JOBS_TOKEN; the route answers 404 when the token is not configured
// (so an unconfigured deployment exposes nothing) and 401 for a wrong token. 200 {ok:true} when every scheduled job is healthy, 503 with the problem list otherwise.
const HEADERS = { "Cache-Control": "no-store, max-age=0", "Content-Type": "application/json; charset=utf-8" } as const;

export const GET = withErrorHandling(async (req: NextRequest) => {
  const expected = process.env.HEALTH_JOBS_TOKEN;
  if (!expected) return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: HEADERS });
  const presented = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!tokenMatches(presented, expected)) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { ...HEADERS, "WWW-Authenticate": "Bearer" } });
  const report = await jobsReport();
  return new Response(JSON.stringify(report), { status: report.ok ? 200 : 503, headers: HEADERS });
});

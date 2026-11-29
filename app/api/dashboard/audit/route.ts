import { NextRequest, NextResponse } from "next/server";
import { guardAuditRoute, auditApiError } from "@/lib/audit/route-guard";
import { parseAuditQuery } from "@/lib/audit/shared";
import { getTenantAuditLog } from "@/lib/audit/tenant-audit-log";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET only - Module 12.7 read-only tenant audit log (no POST/PUT/PATCH/DELETE handlers exist, so Next
// answers 405 to any write verb). Tenant is taken from the guarded request context, never from input.
async function GETImpl(req: NextRequest) {
  const guard = await guardAuditRoute(req);
  if (!guard.ok) return guard.response;
  const parsed = parseAuditQuery(req.nextUrl.searchParams, await getTenantTimezone(guard.tenantId));
  if (!parsed.ok) return auditApiError(400, "validation_error", parsed.message);
  // No local try/catch: an unexpected failure must reach withErrorHandling, which logs it, reports it to Sentry and
  // answers with the standard {error,message,retryable,requestId} 500 (a bare catch here used to swallow it silently).
  const page = await getTenantAuditLog(guard.tenantId, parsed.filters, { limit: parsed.limit, cursor: parsed.cursor, page: parsed.page });
  return NextResponse.json(page, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);

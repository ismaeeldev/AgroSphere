import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { buildCustomerDataExport } from "@/lib/profile/export-data";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/profile/export - SF-B (GDPR Art. 15/20): the signed-in customer downloads their own data from THIS store as JSON.
// POST + CSRF (a cross-site GET must not be able to trigger or read it); tenant from the subdomain only; rate limited (heavy read).
async function handler(req: NextRequest) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  const rl = await limit({ prefix: "ratelimit:customer-export", key: `${tenantId}:${customer.id}`, limit: 5, windowSec: 3600, onError: "memory", logTag: "customer-export" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "You have exported your data several times recently. Please try again later.") as NextResponse;

  const data = await buildCustomerDataExport(tenantId, customer.id);
  if (!data) return apiError(404, "not_found", "Account not found.");
  return new NextResponse(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="my-data.json"',
      "Cache-Control": "no-store",
    },
  });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

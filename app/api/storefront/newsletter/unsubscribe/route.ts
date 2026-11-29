import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { apiError, clientIp, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { tokenSchema } from "@/lib/newsletter/shared";
import { unsubscribeNewsletter } from "@/lib/newsletter/service";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST { token } - unsubscribes (idempotent). The page posts after render so a scanner prefetching the emailed link does not unsubscribe anyone.
async function handler(req: NextRequest) {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return apiError(400, "store_unavailable", "This store is unavailable right now.");
  const rl = await limit({ prefix: "ratelimit:newsletter:token", key: `${tenant.tenantId}:${clientIp(req)}`, limit: 30, windowSec: 15 * 60, onError: "memory", logTag: "newsletter-token" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Please try again shortly.") as NextResponse;
  const parsed = tokenSchema.safeParse(await req.json().catch(() => null));
  const bad = NextResponse.json({ error: "token_invalid", message: "This unsubscribe link is not valid.", retryable: false }, { status: 400 });
  if (!parsed.success) return bad;
  const result = await unsubscribeNewsletter(tenant.tenantId, parsed.data.token);
  return result.ok ? NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }) : bad;
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

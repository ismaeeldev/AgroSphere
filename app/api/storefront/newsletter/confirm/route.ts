import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { apiError, clientIp, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { tokenSchema } from "@/lib/newsletter/shared";
import { confirmNewsletter } from "@/lib/newsletter/service";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST { token } - consumes the single-use confirm token. A POST (the /newsletter/confirm PAGE posts after render), never a
// GET side effect, so mail scanners that prefetch the link cannot burn the token.
const MESSAGES = {
  invalid: "This confirmation link is not valid. It may have been mistyped or replaced by a newer one.",
  expired: "This confirmation link has expired. Sign up again from the store to get a new one.",
} as const;

async function handler(req: NextRequest) {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return apiError(400, "store_unavailable", "This store is unavailable right now.");
  const rl = await limit({ prefix: "ratelimit:newsletter:token", key: `${tenant.tenantId}:${clientIp(req)}`, limit: 30, windowSec: 15 * 60, onError: "memory", logTag: "newsletter-token" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Please try again shortly.") as NextResponse;
  const parsed = tokenSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "token_invalid", reason: "invalid", message: MESSAGES.invalid, retryable: false }, { status: 400 });
  const chrome = await getStorefrontChromeData(tenant.tenantId);
  const result = await confirmNewsletter(tenant.tenantId, parsed.data.token, { subdomain: tenant.subdomain, storeName: chrome.tenantName || "this store" });
  if (!result.ok) return NextResponse.json({ error: `token_${result.reason}`, reason: result.reason, message: MESSAGES[result.reason], retryable: false }, { status: 400 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

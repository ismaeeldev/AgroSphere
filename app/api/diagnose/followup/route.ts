import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { getOrSetAnonymousId } from "@/lib/guest-identity";
import { resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getCachedTenant } from "@/lib/tenant-cache";
import { answerFollowup, checkFollowupRate, startFollowup } from "@/lib/diagnosis/followup/service";
import { BodyTooLargeError, readBodyCapped } from "@/lib/rag/read-body";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/diagnose/followup - RAG-2 guided diagnosis follow-up (server-side state machine, see lib/diagnosis/followup).
//   { requestId, action: "start" }                                  -> { state:"asking", step, total, question, nonce } | { state:"done", result }
//   { requestId, action: "answer", questionId, answer, nonce }      -> next question | final advice
// Tenant from the request's own subdomain, identity from the session / signed guest cookie, Business plan + the tenant's "Smart
// assistant" flag, CSRF origin check outermost, per-identity rate limit. NO Kindwise call. Errors: { error, message, retryable }.

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 2 * 1024;
const err = (status: number, error: string, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  NextResponse.json({ error, message, retryable: status === 429 || status >= 500, ...extra }, { status, headers: { ...NO_STORE, ...headers } });

async function handler(req: NextRequest): Promise<NextResponse> {
  const resolved = await resolveCustomerApiTenant(req);
  if (!resolved) return err(404, "not_found", "This store is unavailable right now.");
  const tenant = await getCachedTenant(resolved.subdomain);
  if (!tenant || tenant.plan !== "business") return err(403, "feature_unavailable", "This feature isn't available on this store.");

  const customer = await getStorefrontCustomer(resolved.tenantId);
  const cookieHolder = new NextResponse(null);
  const anonymousId = getOrSetAnonymousId(req, cookieHolder);
  const identity = customer ? { userId: customer.id, anonymousId: null } : { userId: null, anonymousId };
  const withCookies = (res: NextResponse) => {
    for (const c of cookieHolder.cookies.getAll()) res.cookies.set(c);
    return res;
  };

  const rate = await checkFollowupRate(customer?.id ?? anonymousId);
  if (!rate.allowed)
    return withCookies(err(429, "rate_limited", "Too many tries. Please wait a moment.", { retryAfterSeconds: rate.retryAfterSeconds }, { "Retry-After": String(rate.retryAfterSeconds) }));

  let body: Record<string, unknown> | null = null;
  try {
    const { bytes } = await readBodyCapped(req, MAX_BODY_BYTES);
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch (e) {
    if (e instanceof BodyTooLargeError) return withCookies(err(413, "validation_error", "That request is too large."));
  }
  if (!body) return withCookies(err(400, "validation_error", "Please choose one of the answers."));

  const out =
    body.action === "answer"
      ? await answerFollowup(resolved.tenantId, identity, { requestId: body.requestId, questionId: body.questionId, answer: body.answer, nonce: body.nonce })
      : body.action === "start"
        ? await startFollowup(resolved.tenantId, identity, body.requestId)
        : null;
  if (!out) return withCookies(err(400, "validation_error", "Please choose one of the answers."));
  if (!out.ok) return withCookies(err(out.status, out.error, out.message));
  return withCookies(NextResponse.json({ status: "ok", ...out.body }, { headers: NO_STORE }));
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));

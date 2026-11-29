import { NextResponse, type NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveChatRouteContext } from "@/lib/ai/chat/route-context";
import { checkFeedbackRate, parseFeedbackInput, saveFeedback } from "@/lib/ai/chat/feedback";
import { withErrorHandling } from "@/lib/with-error-handling";
import { BodyTooLargeError, readBodyCapped } from "@/lib/rag/read-body";

// RAG-2 - POST /api/chat/feedback { messageId, rating: "up" | "down" | "clear", reason? }.
// Tenant from the request's own subdomain (chatbot must be live = Business plan + enabled), the rater from the SESSION identity
// (customer or guest cookie). CSRF origin check outermost, then the per-identity limit, then validation, then a tenant-RLS write.
// Error shape everywhere: { error, message, retryable }.

const noStore = { "Cache-Control": "no-store" };
const MAX_BODY_BYTES = 2 * 1024;

const fail = (status: number, error: string, message: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, message, retryable: status === 429 || status >= 500, ...extra }, { status, headers: noStore });

async function postHandler(req: NextRequest): Promise<NextResponse> {
  const ctx = await resolveChatRouteContext(req);
  if (!ctx.ok) return ctx.response;

  const rate = await checkFeedbackRate(ctx.identity);
  if (!rate.allowed)
    return ctx.withCookies(
      NextResponse.json(
        { error: "rate_limited", message: "Too many requests. Please try again in a moment.", retryable: true, retryAfterSeconds: rate.retryAfterSeconds },
        { status: 429, headers: { ...noStore, "Retry-After": String(rate.retryAfterSeconds) } },
      ),
    );

  let body: unknown = null;
  try {
    const { bytes } = await readBodyCapped(req, MAX_BODY_BYTES);
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    if (e instanceof BodyTooLargeError) return ctx.withCookies(fail(413, "validation_error", "That request is too large."));
  }
  const parsed = parseFeedbackInput(body);
  if (!parsed.ok) return ctx.withCookies(fail(400, "validation_error", parsed.message));

  const result = await saveFeedback(ctx.tenantId, ctx.identity, parsed.value);
  if (result === "not_found") return ctx.withCookies(fail(404, "not_found", "We could not find that answer."));
  return ctx.withCookies(NextResponse.json({ ok: true, rating: result === "cleared" ? null : parsed.value.rating }, { headers: noStore }));
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

import { NextResponse, type NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveChatRouteContext } from "@/lib/ai/chat/route-context";
import { acknowledgeDisclaimer, clearConversation, getLatestSession, loadRecentMessages } from "@/lib/ai/chat/store";
import { withErrorHandling } from "@/lib/with-error-handling";
import { loadOwnFeedback } from "@/lib/ai/chat/feedback";
import { checkIpCeiling, VISITOR_LIMIT_MESSAGE } from "@/lib/ai/byok/visitor-limits";
import { clientIp } from "@/lib/rate-limit/ip";
import { isDemoTenantSubdomain } from "@/lib/diagnosis/demo-limit";
import { DEMO_CHAT_LIMIT, DEMO_CHAT_MESSAGES, getDemoChatUsed } from "@/lib/ai/chat/demo-limit";

// Module 11.2 - chat session / disclaimer state.
//   GET  -> { sessionId, acknowledged } for the visitor's latest session (userId for a customer, anonymousId
//           for a guest). acknowledged:false/sessionId:null = show the disclaimer overlay.
//   POST -> records disclaimerAcknowledgedAt on the ChatSession (creating it if needed) and returns it.
// A guest's history is never merged into an account created later: sessions are looked up by the CURRENT
// identity only (Module 7.4's documented non-merge exception).

const noStore = { "Cache-Control": "no-store" };

async function GETImpl(req: NextRequest) {
  const ctx = await resolveChatRouteContext(req);
  if (!ctx.ok) return ctx.response;
  // Demo store: an anonymous visitor gets an empty state and NO session or anonymous rows; the UI asks them to sign in.
  const demo = isDemoTenantSubdomain(req.headers.get("x-tenant-subdomain"));
  if (demo && ctx.identity.kind !== "user")
    return ctx.withCookies(NextResponse.json({ sessionId: null, acknowledged: false, messages: [], feedback: {}, demo: { signedIn: false, used: null, limit: DEMO_CHAT_LIMIT } }, { headers: noStore }));
  const s = await getLatestSession(ctx.tenantId, ctx.identity);
  const acknowledged = !!s?.disclaimerAcknowledgedAt;
  const messages = acknowledged ? await loadRecentMessages(ctx.tenantId, s!.id) : [];
  // RAG-2: the visitor's own thumbs, so the buttons are restored after a reload (assistant messages only).
  const feedback = await loadOwnFeedback(ctx.tenantId, ctx.identity, messages.filter((m) => m.role === "assistant").map((m) => m.id)).catch(() => ({}));
  return ctx.withCookies(
    NextResponse.json({
        sessionId: acknowledged ? s!.sessionId : null, acknowledged, messages, feedback,
        ...(demo ? { demo: { signedIn: true, used: await getDemoChatUsed(ctx.tenantId, ctx.identity.value), limit: DEMO_CHAT_LIMIT } } : {}),
      }, { headers: noStore }),
  );
}

async function postHandler(req: NextRequest) {
  const ctx = await resolveChatRouteContext(req);
  if (!ctx.ok) return ctx.response;
  if (isDemoTenantSubdomain(req.headers.get("x-tenant-subdomain")) && ctx.identity.kind !== "user")
    return ctx.withCookies(NextResponse.json({ error: "sign_in_required", message: DEMO_CHAT_MESSAGES.signInRequired, retryable: false }, { status: 401, headers: noStore }));
  // F-2716: a script that discards its cookie mints a new identity and session row each time; a per-IP hourly ceiling stops that.
  const ip = await checkIpCeiling({ tenantId: ctx.tenantId, ip: clientIp(req.headers), bucket: "session" });
  if (!ip.allowed)
    return ctx.withCookies(
      NextResponse.json({ error: "visitor_limited", message: VISITOR_LIMIT_MESSAGE, retryable: true, retryAfterSeconds: ip.retryAfterSeconds }, { status: 429, headers: { ...noStore, "Retry-After": String(ip.retryAfterSeconds) } }),
    );
  const s = await acknowledgeDisclaimer(ctx.tenantId, ctx.identity);
  return ctx.withCookies(
    NextResponse.json(
      { sessionId: s.sessionId, acknowledged: true, acknowledgedAt: s.disclaimerAcknowledgedAt?.toISOString() ?? null },
      { headers: noStore },
    ),
  );
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

export const GET = withErrorHandling(GETImpl);

// F-2775: "Clear conversation" removes this visitor's own messages (shared devices must not show the last person's questions).
async function deleteHandler(req: NextRequest) {
  const ctx = await resolveChatRouteContext(req);
  if (!ctx.ok) return ctx.response;
  const removed = await clearConversation(ctx.tenantId, ctx.identity);
  return ctx.withCookies(NextResponse.json({ cleared: true, removed }, { headers: noStore }));
}

export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));

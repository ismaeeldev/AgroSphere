import { NextResponse, type NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveChatRouteContext } from "@/lib/ai/chat/route-context";
import { acknowledgeDisclaimer, getLatestSession, loadRecentMessages } from "@/lib/ai/chat/store";

// Module 11.2 - chat session / disclaimer state.
//   GET  -> { sessionId, acknowledged } for the visitor's latest session (userId for a customer, anonymousId
//           for a guest). acknowledged:false/sessionId:null = show the disclaimer overlay.
//   POST -> records disclaimerAcknowledgedAt on the ChatSession (creating it if needed) and returns it.
// A guest's history is never merged into an account created later: sessions are looked up by the CURRENT
// identity only (Module 7.4's documented non-merge exception).

const noStore = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  const ctx = await resolveChatRouteContext(req);
  if (!ctx.ok) return ctx.response;
  const s = await getLatestSession(ctx.tenantId, ctx.identity);
  const acknowledged = !!s?.disclaimerAcknowledgedAt;
  const messages = acknowledged ? await loadRecentMessages(ctx.tenantId, s!.id) : [];
  return ctx.withCookies(
    NextResponse.json({ sessionId: acknowledged ? s!.sessionId : null, acknowledged, messages }, { headers: noStore }),
  );
}

async function postHandler(req: NextRequest) {
  const ctx = await resolveChatRouteContext(req);
  if (!ctx.ok) return ctx.response;
  const s = await acknowledgeDisclaimer(ctx.tenantId, ctx.identity);
  return ctx.withCookies(
    NextResponse.json(
      { sessionId: s.sessionId, acknowledged: true, acknowledgedAt: s.disclaimerAcknowledgedAt?.toISOString() ?? null },
      { headers: noStore },
    ),
  );
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, postHandler);

import { NextResponse, type NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { checkAndReserveAiCostBudget, releaseAiCostBudget } from "@/lib/ai/cost-budget";
import { anthropicStreamer, embedWithOpenAi, openAiStreamer } from "@/lib/ai/chat/llm";
import { checkChatThrottle } from "@/lib/ai/chat/rate-limit";
import { retrieveTenantChunks } from "@/lib/ai/chat/retrieval";
import { resolveChatRouteContext } from "@/lib/ai/chat/route-context";
import { runChat, type ChatDeps } from "@/lib/ai/chat/service";
import { eventsToResponse } from "@/lib/ai/chat/stream";
import { dbChatStore } from "@/lib/ai/chat/store";
import { inngest } from "@/lib/inngest/client";
import { isAiError, toApiErrorResponse } from "@/lib/ai/resilience";
import { CHAT_RESPONSE_EVENT } from "@/lib/moderation/pipelines";

// Module 11.2 - the real RAG chatbot endpoint (replaces the temporary bare OpenAI proxy).
// Request:  POST { sessionId, message }
// Success:  200 application/x-ndjson, one JSON object per line:
//             {"t":"delta","v":"..."}*  then  {"t":"sources","v":[{documentId,name}]}?  then  {"t":"done"}
//           or, if the vendor dies mid-answer, {"t":"error","code":"llm_error",...} instead of done.
// Failure (before any token): JSON { error, message, retryable, retryAfterSeconds? }
//             429 session_throttled | 429 daily_cap | 409 disclaimer_required | 502 llm_error | 404 chatbot_unavailable

export const runtime = "nodejs";
export const maxDuration = 60;

const deps: ChatDeps = {
  throttle: (identityValue) => checkChatThrottle(identityValue),
  reserveBudget: (tenantId, cost) => checkAndReserveAiCostBudget(tenantId, "openai", cost),
  releaseBudget: (tenantId, cost) => releaseAiCostBudget(tenantId, "openai", cost),
  embed: embedWithOpenAi,
  retrieve: retrieveTenantChunks,
  stream: openAiStreamer,
  fallbackStream: process.env.ANTHROPIC_API_KEY ? anthropicStreamer : null,
  store: dbChatStore,
  // Module 11.4: queue the post-hoc safety scan AFTER the turn is saved; never awaited, failures only logged.
  afterTurnSaved: (tenantId, chatMessageId) => {
    inngest
      .send({ name: CHAT_RESPONSE_EVENT, data: { tenantId, chatMessageId } })
      .catch((err: unknown) => console.error("[ai-chat] could not queue anomaly check", err));
  },
};

const noStore = { "Cache-Control": "no-store" };

async function postHandler(req: NextRequest): Promise<NextResponse> {
  const ctx = await resolveChatRouteContext(req);
  if (!ctx.ok) return ctx.response;

  const body = (await req.json().catch(() => null)) as { sessionId?: unknown; message?: unknown } | null;
  try {
    const result = await runChat(deps, {
      tenantId: ctx.tenantId,
      identity: ctx.identity,
      sessionId: body?.sessionId,
      message: body?.message,
    });
    if (result.kind === "rejected") {
      const retryAfter = result.body.retryAfterSeconds;
      return ctx.withCookies(
        NextResponse.json(result.body, {
          status: result.status,
          headers: retryAfter ? { ...noStore, "Retry-After": String(retryAfter) } : noStore,
        }),
      );
    }
    const res = new NextResponse(eventsToResponse(result.events), {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
    return ctx.withCookies(res);
  } catch (err) {
    console.error("[ai-chat] unexpected failure", err);
    if (isAiError(err)) {
      // Typed AI failure that escaped the pipeline (e.g. budget helper): stable code, friendly copy, Retry-After when known.
      const r = toApiErrorResponse(err);
      return NextResponse.json({ ...r.body, retryable: err.retryable }, { status: r.status, headers: { ...noStore, ...r.headers } });
    }
    return NextResponse.json(
      { error: "server_error", message: "Something went wrong — please try again.", retryable: true },
      { status: 500, headers: noStore },
    );
  }
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, postHandler);

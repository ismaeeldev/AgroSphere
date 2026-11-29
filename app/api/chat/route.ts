import { NextResponse, type NextRequest } from "next/server";
import { resolveMentionedProducts } from "@/lib/ai/chat/product-links";
import { isDemoTenantCached } from "@/lib/demo/email-policy";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { checkAndReserveAiCostBudget, releaseAiCostBudget } from "@/lib/ai/cost-budget";
import { anthropicAgentLlm, anthropicStreamer, embedWithOpenAi, openAiAgentLlm, openAiStreamer, withAgentFallback } from "@/lib/ai/chat/llm";
import { checkChatMonthlyCap } from "@/lib/ai/chat/monthly-cap";
import { checkChatThrottle } from "@/lib/ai/chat/rate-limit";
import { retrieveTenantChunks } from "@/lib/ai/chat/retrieval";
import { resolveChatRouteContext } from "@/lib/ai/chat/route-context";
import { runChatWithAgent, type AgentChatDeps } from "@/lib/ai/tools/agent-service";
import { eventsToResponse } from "@/lib/ai/chat/stream";
import { dbChatStore } from "@/lib/ai/chat/store";
import { inngest } from "@/lib/inngest/client";
import { isAiError, toApiErrorResponse } from "@/lib/ai/resilience";
import { CHAT_RESPONSE_EVENT } from "@/lib/moderation/pipelines";
import { logServerError, reportError } from "@/lib/error-reporting";
import { resolveRequestId, withRequestLogging } from "@/lib/logger";
import { BodyTooLargeError, readBodyCapped } from "@/lib/rag/read-body";
import { ragV2Enabled } from "@/lib/rag/flag";
import { createCachedEmbedder } from "@/lib/rag/embedding-cache";
import { aiCtx, runWithAiContext } from "@/lib/ai/byok/context";
import { byokEnforced } from "@/lib/ai/keys";
import { checkVisitorLimits, checkIpCeiling, VISITOR_LIMIT_MESSAGE } from "@/lib/ai/byok/visitor-limits";
import { getTenantAiSettings } from "@/lib/ai/byok/tenant-settings";
import { clientIp } from "@/lib/rate-limit/ip";
import { gateFinalize, gateRelease, gateReserve } from "@/lib/ai/byok/gate";
import type { ChatEvent } from "@/lib/ai/chat/service";
import { isDemoTenantSubdomain } from "@/lib/diagnosis/demo-limit";
import { DEMO_CHAT_LIMIT, DEMO_CHAT_MESSAGES, claimDemoChatMessage, releaseDemoChatMessage } from "@/lib/ai/chat/demo-limit";

// Module 11.2 - the real RAG chatbot endpoint (replaces the temporary bare OpenAI proxy).
// Request:  POST { sessionId, message }
// Success:  200 application/x-ndjson, one JSON object per line:
//             {"t":"delta","v":"..."}*  then  {"t":"sources","v":[{documentId,name}]}?  then  {"t":"done"}
//           or, if the vendor dies mid-answer, {"t":"error","code":"llm_error",...} instead of done.
// Failure (before any token): JSON { error, message, retryable, retryAfterSeconds? }
//             429 session_throttled | 429 daily_cap | 409 disclaimer_required | 502 llm_error | 404 chatbot_unavailable

export const runtime = "nodejs";
export const maxDuration = 30; // SRS 5.9a.1 hard ceiling

// rg1: tenants on the RAG v2 flag get a 24 h, tenant-keyed query-embedding cache (Redis, fail-open); everyone else embeds as before.
const cachedEmbedder = createCachedEmbedder((text) => embedWithOpenAi(text));

const deps: AgentChatDeps = {
  throttle: (identityValue) => checkChatThrottle(identityValue),
  // BYOK gate: legacy platform cap when AI_BYOK_ENFORCED is off, for the demo tenant and during the transition (lib/ai/byok/gate.ts).
  reserveBudget: (tenantId, cost) => gateReserve(tenantId, cost, () => checkAndReserveAiCostBudget(tenantId, "openai", cost)),
  isDemoTenant: (tenantId) => isDemoTenantCached(tenantId, async (id) => (await prisma.tenant.findUnique({ where: { id }, select: { isDemo: true } }))?.isDemo === true),
  monthlyCap: (tenantId) => checkChatMonthlyCap(tenantId),
  releaseBudget: (tenantId, cost) => gateRelease(tenantId, cost, () => releaseAiCostBudget(tenantId, "openai", cost)),
  embed: (text, tenantId) => (tenantId && ragV2Enabled(tenantId) ? cachedEmbedder(tenantId, text).then((r) => r.vector) : embedWithOpenAi(text)),
  ragV2Enabled,
  retrieve: retrieveTenantChunks,
  stream: openAiStreamer,
  fallbackStream: anthropicStreamer, // the resolver decides whether an Anthropic key is allowed (opt-in, own key); no env read here (R-2)
  store: dbChatStore,
  // RAG-2: used ONLY when the tenant switched on "Smart assistant (tools)"; any failure there falls back to the plain pipeline above.
  agentLlm: withAgentFallback(openAiAgentLlm, anthropicAgentLlm),
  resolveProducts: resolveMentionedProducts,
  // Module 11.4: queue the post-hoc safety scan AFTER the turn is saved; never awaited, failures only logged.
  afterTurnSaved: (tenantId, chatMessageId) => {
    inngest
      .send({ name: CHAT_RESPONSE_EVENT, data: { tenantId, chatMessageId } })
      .catch((err: unknown) => console.error("[ai-chat] could not queue anomaly check", err));
  },
};

/** Runs the reconcile / release step once the stream ends: an answer that errored mid-way does not count (R-25). */
async function* finalizing(events: AsyncGenerator<ChatEvent>, aiC: ReturnType<typeof aiCtx>): AsyncGenerator<ChatEvent> {
  let failed = false;
  try {
    for await (const ev of events) {
      if (ev.t === "error") failed = true;
      yield ev;
    }
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    await gateFinalize(failed ? "failed" : "delivered", aiC).catch(() => undefined);
  }
}

const noStore = { "Cache-Control": "no-store" };

/** Demo store: adds demoUsed/demoLimit to the done event and gives the claimed credit back when no answer was delivered. */
async function* demoMetering(events: AsyncGenerator<ChatEvent>, tenantId: string, userId: string, used: number): AsyncGenerator<ChatEvent | (Extract<ChatEvent, { t: "done" }> & { demoUsed: number; demoLimit: number })> {
  let delivered = false;
  try {
    for await (const ev of events) {
      if (ev.t === "done") {
        delivered = true;
        yield { ...ev, demoUsed: used, demoLimit: DEMO_CHAT_LIMIT };
        continue;
      }
      yield ev;
    }
  } finally {
    if (!delivered) await releaseDemoChatMessage(tenantId, userId);
  }
}

// A chat turn is a session id plus at most MESSAGE_MAX_CHARS characters; 16 KB is generous and stops a streamed multi-MB body.
const MAX_BODY_BYTES = 16 * 1024;

async function postHandler(req: NextRequest): Promise<NextResponse> {
  try {
    const ctx = await resolveChatRouteContext(req);
    if (!ctx.ok) return ctx.response;

    // Demo store only: a signed-in customer is required, checked before any body, AI, embedding or budget work.
    const demo = isDemoTenantSubdomain(req.headers.get("x-tenant-subdomain"));
    const demoUserId = ctx.identity.kind === "user" ? ctx.identity.value : null;
    if (demo && !demoUserId)
      return ctx.withCookies(NextResponse.json({ error: "sign_in_required", message: DEMO_CHAT_MESSAGES.signInRequired, retryable: false }, { status: 401, headers: noStore }));

    let body = null as { sessionId?: unknown; message?: unknown } | null;
    try {
      const { bytes } = await readBodyCapped(req, MAX_BODY_BYTES);
      body = JSON.parse(new TextDecoder().decode(bytes)) as { sessionId?: unknown; message?: unknown } | null;
    } catch (e) {
      if (e instanceof BodyTooLargeError)
        return NextResponse.json({ error: "validation_error", message: "That message is too long.", retryable: false }, { status: 413, headers: noStore });
    }
    if (body === null || typeof body !== "object")
      return NextResponse.json({ error: "validation_error", message: "Type a message first.", retryable: false }, { status: 400, headers: noStore });
    // BYOK abuse protection (R-24): per-visitor + per-IP hourly limits, stricter for guests, owner may tighten. Never for the demo tenant.
    if (byokEnforced() && !(await deps.isDemoTenant!(ctx.tenantId).catch(() => false))) {
      const ownerPerHour = (await getTenantAiSettings(ctx.tenantId).catch(() => null))?.perVisitorPerHour ?? null;
      const v = await checkVisitorLimits({ tenantId: ctx.tenantId, kind: ctx.identity.kind === "user" ? "customer" : "guest", visitorId: ctx.identity.value, ip: clientIp(req.headers), ownerPerHour });
      if (!v.allowed) return ctx.withCookies(NextResponse.json({ error: "visitor_limited", message: VISITOR_LIMIT_MESSAGE, retryable: true, retryAfterSeconds: v.retryAfterSeconds }, { status: 429, headers: { ...noStore, "Retry-After": String(v.retryAfterSeconds) } }));
    }
    // F-3309: without tenant-owned-key enforcement the per-visitor limits above do not run; the per-IP ceiling still does, so dropping the cookie does not reset it.
    if (!byokEnforced()) {
      const ip = await checkIpCeiling({ tenantId: ctx.tenantId, ip: clientIp(req.headers), bucket: "chat" });
      if (!ip.allowed) return ctx.withCookies(NextResponse.json({ error: "visitor_limited", message: VISITOR_LIMIT_MESSAGE, retryable: true, retryAfterSeconds: ip.retryAfterSeconds }, { status: 429, headers: { ...noStore, "Retry-After": String(ip.retryAfterSeconds) } }));
    }
    // Demo store: claim one of the customer's 10 messages atomically before the pipeline runs.
    let demoUsed: number | null = null;
    if (demo && demoUserId) {
      demoUsed = await claimDemoChatMessage(ctx.tenantId, demoUserId);
      if (demoUsed === null)
        return ctx.withCookies(NextResponse.json({ error: "demo_credit_exhausted", message: DEMO_CHAT_MESSAGES.exhausted, used: DEMO_CHAT_LIMIT, limit: DEMO_CHAT_LIMIT, retryable: false }, { status: 403, headers: noStore }));
    }
    const releaseDemo = () => (demo && demoUserId && demoUsed !== null ? releaseDemoChatMessage(ctx.tenantId, demoUserId) : Promise.resolve());
    // Everything below runs inside one AI context: key resolution, ledger rows and counters are bound to this tenant + message.
    let result;
    try {
      result = await runWithAiContext({ tenantId: ctx.tenantId }, async () => {
        const aiC = aiCtx();
        const r = await runChatWithAgent(deps, {
          tenantId: ctx.tenantId,
          identity: ctx.identity,
          sessionId: body.sessionId,
          message: body.message,
        });
        if (r.kind === "rejected") {
          if (r.status >= 500) await gateFinalize("failed", aiC).catch(() => undefined);
          return r;
        }
        return { ...r, events: finalizing(r.events, aiC) };
      });
    } catch (e) {
      await releaseDemo();
      throw e;
    }
    if (result.kind === "rejected") {
      await releaseDemo(); // a rejected turn never burns a demo credit
      const retryAfter = result.body.retryAfterSeconds;
      return ctx.withCookies(
        NextResponse.json(result.body, {
          status: result.status,
          headers: retryAfter ? { ...noStore, "Retry-After": String(retryAfter) } : noStore,
        }),
      );
    }
    const events = demo && demoUserId && demoUsed !== null ? demoMetering(result.events, ctx.tenantId, demoUserId, demoUsed) : result.events;
    const res = new NextResponse(eventsToResponse(events as AsyncGenerator<ChatEvent>), {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
    return ctx.withCookies(res);
  } catch (err) {
    const rctx = { route: "/api/chat", method: "POST", source: "server" as const, requestId: resolveRequestId(req), tenantId: req.headers.get("x-tenant-id") };
    try { logServerError(err, rctx); } catch {}
    reportError(err, rctx); // 14.2: redacted log + shared reporter instead of raw console.error(err)
    if (isAiError(err)) {
      // Typed AI failure that escaped the pipeline (e.g. budget helper): stable code, friendly copy, Retry-After when known.
      const r = toApiErrorResponse(err);
      return NextResponse.json({ ...r.body, retryable: err.retryable }, { status: r.status, headers: { ...noStore, ...r.headers } });
    }
    return NextResponse.json(
      { error: "server_error", message: "Something went wrong — please try again.", retryable: true, requestId: rctx.requestId },
      { status: 500, headers: { ...noStore, "x-request-id": rctx.requestId } },
    );
  }
}

// Not wrapped by withErrorHandling (NDJSON stream allowlist), but it still gets the request_start/request_end lifecycle lines and the
// x-request-id response header (14.3); the try/catch above owns its error shape and reporting.
export const POST = withRequestLogging(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

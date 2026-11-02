import {
  DAILY_CAP_MESSAGE,
  ESTIMATED_CHAT_COST_USD,
  LLM_ERROR_MESSAGE,
  MESSAGE_MAX_CHARS,
  NO_GROUNDED_ANSWER_TEXT,
  SESSION_COOLDOWN_SECONDS,
  THROTTLE_MESSAGE,
} from "./constants";
import { openStreamWithFallback, type EmbedFn, type Streamer } from "./llm";
import { type RetrievedChunk } from "./prompt";
import { fitPrompt } from "./prompt-budget";
import { classifyVendorError } from "@/lib/ai/resilience";
import type { RetrieveFn } from "./retrieval";
import type { ChatIdentity, ChatStore } from "./store";

// Module 11.2 - the RAG request pipeline as a pure, dependency-injected function (the route wires the real
// Upstash/OpenAI/Postgres deps; tests wire fakes). Order is load-bearing:
//   validate -> per-session throttle -> session/disclaimer check -> TENANT DAILY COST CAP -> embed
//   -> tenant-scoped retrieval -> prompt (base + disclaimer + persona + prefix + excerpts) -> stream -> persist.
// checkAndReserveAiCostBudget runs BEFORE the embedding call, so a capped tenant is never billed for either.

export type ChatEvent =
  | { t: "delta"; v: string }
  | { t: "sources"; v: Array<{ documentId: string; name: string }> }
  | { t: "done" }
  | { t: "error"; code: "llm_error"; message: string };

export interface ChatDeps {
  throttle(identityValue: string): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  reserveBudget(tenantId: string, estimatedCost: number): Promise<{ allowed: boolean }>;
  /**
   * Optional give-back of the reservation when NO paid call succeeded (embedding failed / circuit open). Once the
   * embedding has been paid for, the reservation is kept (conservative over-count; the completion may have run).
   */
  releaseBudget?(tenantId: string, estimatedCost: number): Promise<void>;
  embed: EmbedFn;
  retrieve: RetrieveFn;
  stream: Streamer;
  fallbackStream: Streamer | null;
  store: ChatStore;
  /**
   * Module 11.4: fire-and-forget hook invoked once the turn is persisted (the route wires an Inngest event for the
   * real-time chat-output anomaly check, SRS 6.12). NEVER awaited: it must add zero latency to the farmer stream.
   */
  afterTurnSaved?: (tenantId: string, assistantMessageId: string) => void;
}

export interface ChatRejection {
  kind: "rejected";
  status: number;
  body: { error: string; message: string; retryable: boolean; retryAfterSeconds?: number };
}

export interface ChatAccepted {
  kind: "stream";
  /** Drives the model to completion and persists the turn. Consumers MUST drain it (even after a client disconnect). */
  events: AsyncGenerator<ChatEvent>;
}

export function llmErrorRejection(retryAfterSeconds?: number): ChatRejection {
  return {
    kind: "rejected",
    status: 502,
    body: { error: "llm_error", message: LLM_ERROR_MESSAGE, retryable: true, ...(retryAfterSeconds ? { retryAfterSeconds } : {}) },
  };
}

/** Maps any pre-stream failure onto the existing 502 llm_error contract, with Retry-After seconds when the vendor gave one. */
function rejectionFor(err: unknown): ChatRejection {
  const e = classifyVendorError(err);
  const secs = e.retryAfterMs !== undefined ? Math.max(1, Math.ceil(e.retryAfterMs / 1000)) : undefined;
  return llmErrorRejection(secs);
}

export function isNoGroundedAnswer(text: string): boolean {
  return text.trim().toLowerCase().startsWith(NO_GROUNDED_ANSWER_TEXT.toLowerCase());
}

export async function runChat(
  deps: ChatDeps,
  input: { tenantId: string; identity: ChatIdentity; sessionId: unknown; message: unknown },
): Promise<ChatRejection | ChatAccepted> {
  const { tenantId, identity } = input;

  if (typeof input.message !== "string" || !input.message.trim())
    return { kind: "rejected", status: 400, body: { error: "validation_error", message: "Type a message first.", retryable: false } };
  if (input.message.length > MESSAGE_MAX_CHARS)
    return {
      kind: "rejected",
      status: 400,
      body: { error: "validation_error", message: `Messages are limited to ${MESSAGE_MAX_CHARS} characters.`, retryable: false },
    };
  if (typeof input.sessionId !== "string" || !input.sessionId)
    return { kind: "rejected", status: 409, body: { error: "disclaimer_required", message: "Please acknowledge the disclaimer first.", retryable: false } };
  const message = input.message.trim();

  // (b1) per-session throttle, keyed by userId (authenticated) or anonymousId (guest).
  const throttle = await deps.throttle(identity.value);
  if (!throttle.allowed)
    return {
      kind: "rejected",
      status: 429,
      body: {
        error: "session_throttled",
        message: THROTTLE_MESSAGE,
        retryable: true,
        retryAfterSeconds: SESSION_COOLDOWN_SECONDS,
      },
    };

  // Session must exist for THIS identity and carry an acknowledged disclaimer (no input before ack).
  const session = await deps.store.findSession(tenantId, input.sessionId, identity);
  if (!session || !session.disclaimerAcknowledgedAt)
    return { kind: "rejected", status: 409, body: { error: "disclaimer_required", message: "Please acknowledge the disclaimer first.", retryable: false } };

  // (b2) tenant-wide daily cost cap - BEFORE any paid call (embedding included).
  const budget = await deps.reserveBudget(tenantId, ESTIMATED_CHAT_COST_USD);
  if (!budget.allowed)
    return { kind: "rejected", status: 429, body: { error: "daily_cap", message: DAILY_CAP_MESSAGE, retryable: false } };

  let chunks: RetrievedChunk[];
  let system: string;
  let history: Awaited<ReturnType<ChatStore["loadHistory"]>>;
  let opened: Awaited<ReturnType<typeof openStreamWithFallback>>;
  let embedded = false;
  try {
    const [embedding, persona, prior] = await Promise.all([
      deps.embed(message).then((v) => {
        embedded = true; // paid: keep the reservation from here on
        return v;
      }),
      deps.store.loadPersona(tenantId),
      deps.store.loadHistory(tenantId, session.id),
    ]);
    let retrieved = await deps.retrieve(tenantId, embedding);
    // Defense in depth: never trust the retriever to be tenant-correct on its own.
    retrieved = retrieved.filter((c) => !!c.id);
    // Hard prompt token budget: system+disclaimer, then newest history, then top chunks trimmed to fit.
    const fitted = fitPrompt({ persona, chunks: retrieved, prior, message });
    if (fitted.droppedHistory || fitted.droppedChunks)
      console.info(`[ai-chat] prompt clipped: history -${fitted.droppedHistory}, chunks -${fitted.droppedChunks}, ~${fitted.tokens} tokens`);
    chunks = fitted.chunks;
    system = fitted.system;
    history = fitted.history;
    opened = await openStreamWithFallback(system, history, deps.stream, deps.fallbackStream);
    if (opened.first === null) throw new Error("empty completion");
  } catch (err) {
    console.error("[ai-chat] pipeline failure before first token", classifyVendorError(err).code);
    // Nothing paid succeeded (embedding failed or was blocked): hand the reservation back.
    if (!embedded) await deps.releaseBudget?.(tenantId, ESTIMATED_CHAT_COST_USD).catch(() => undefined);
    return rejectionFor(err);
  }

  const { first, rest } = opened;
  const sessionRowId = session.id;

  async function* events(): AsyncGenerator<ChatEvent> {
    let answer = first as string;
    yield { t: "delta", v: answer };
    let failed = false;
    try {
      for (;;) {
        const n = await rest.next();
        if (n.done) break;
        answer += n.value;
        yield { t: "delta", v: n.value };
      }
    } catch (err) {
      failed = true;
      console.error("[ai-chat] stream interrupted", err);
    }

    const grounded = chunks.length > 0 && !isNoGroundedAnswer(answer);
    const used = grounded ? chunks : [];
    const sourceChunkIds = used.map((c) => c.id);
    try {
      const assistantMessageId = await deps.store.saveTurn(tenantId, sessionRowId, message, answer, sourceChunkIds);
      if (assistantMessageId && deps.afterTurnSaved) {
        try {
          deps.afterTurnSaved(tenantId, assistantMessageId); // not awaited by design
        } catch (hookErr) {
          console.error("[ai-chat] anomaly hook threw (ignored)", hookErr);
        }
      }
    } catch (err) {
      console.error("[ai-chat] failed to write chat log", err);
    }

    if (failed) {
      yield { t: "error", code: "llm_error", message: LLM_ERROR_MESSAGE };
      return;
    }
    if (used.length) {
      const seen = new Map<string, string>();
      for (const c of used) if (!seen.has(c.documentId)) seen.set(c.documentId, c.documentName);
      yield { t: "sources", v: [...seen].map(([documentId, name]) => ({ documentId, name })) };
    }
    yield { t: "done" };
  }

  return { kind: "stream", events: events() };
}

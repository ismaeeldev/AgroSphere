import {
  CHAT_MONTHLY_CAP_MESSAGE,
  DAILY_CAP_MESSAGE,
  ESTIMATED_CHAT_COST_USD,
  fallbackTopUpUsd,
  LLM_ERROR_MESSAGE,
  MESSAGE_MAX_CHARS,
  NO_GROUNDED_ANSWER_TEXT,
  SESSION_COOLDOWN_SECONDS,
  THROTTLE_MESSAGE,
} from "./constants";
import { detectEmergency, EMERGENCY_REPLY } from "@/lib/ai/chat/emergency";
import { isPriceOrStockQuestion, PRICE_STOCK_REPLY } from "@/lib/ai/chat/price-question";
import { followUpQuery } from "@/lib/ai/chat/follow-up";
import { openStreamWithFallback, type Streamer } from "./llm";
import { type RetrievedChunk } from "./prompt";
import { fitPrompt } from "./prompt-budget";
import { DEMO_AI_CAP_MESSAGE } from "@/lib/demo/constants";
import { classifyVendorError } from "@/lib/ai/resilience";
import type { RetrieveFn } from "./retrieval";
import { shouldShortCircuitNoContext } from "./small-talk";
import { redactPersonalDetails } from "./redact";
import { checkGrounding, UNVERIFIED_NOTE } from "@/lib/rag/grounding";
import { isDoseQuestion, needsDoseFooter, DOSE_FOOTER } from "@/lib/ai/chat/dose-question";
import { citationLabel } from "@/lib/rag/metadata";
import type { ChatIdentity, ChatStore } from "./store";

// Module 11.2 - the RAG request pipeline as a pure, dependency-injected function (the route wires the real
// Upstash/OpenAI/Postgres deps; tests wire fakes). Order is load-bearing:
//   validate -> per-session throttle -> session/disclaimer check -> TENANT DAILY COST CAP -> embed
//   -> tenant-scoped retrieval -> prompt (base + disclaimer + persona + prefix + excerpts) -> stream -> persist.
// checkAndReserveAiCostBudget runs BEFORE the embedding call, so a capped tenant is never billed for either.

export type ChatEvent =
  | { t: "delta"; v: string }
  | { t: "sources"; v: Array<{ documentId: string; name: string }> }
  | { t: "products"; v: Array<{ productId: string; name: string }> }
  | { t: "done"; messageId?: string }
  | { t: "error"; code: "llm_error"; message: string };

export interface ChatDeps {
  throttle(identityValue: string): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  /** BYOK: a refusal may carry its own polite customer message (company limit / assistant unavailable). */
  reserveBudget(tenantId: string, estimatedCost: number): Promise<{ allowed: boolean; message?: string; code?: string }>;
  /** Audit C-008: plan limit `ai-chat-messages` per billing month (read-only, checked before any paid call). Absent = not enforced (tests). */
  monthlyCap?(tenantId: string): Promise<{ allowed: boolean }>;
  /** Module 15.4: true for the demo tenant, whose cap-exceeded copy is demo-specific (no 'upgrade' framing). */
  isDemoTenant?(tenantId: string): Promise<boolean>;
  /**
   * Optional give-back of the reservation when NO paid call succeeded (embedding failed / circuit open). Once the
   * embedding has been paid for, the reservation is kept (conservative over-count; the completion may have run).
   */
  releaseBudget?(tenantId: string, estimatedCost: number): Promise<void>;
  /** rg1: the tenant id lets the route use the tenant-keyed query-embedding cache for tenants on the RAG v2 flag. */
  embed: (text: string, tenantId?: string) => Promise<number[]>;
  retrieve: RetrieveFn;
  /** rg1: true for tenants on the improved-RAG flag (citations prompt, grounding check). Default: not enabled. */
  ragV2Enabled?(tenantId: string): boolean;
  stream: Streamer;
  fallbackStream: Streamer | null;
  store: ChatStore;
  /**
   * Module 11.4: fire-and-forget hook invoked once the turn is persisted (the route wires an Inngest event for the
   * real-time chat-output anomaly check, SRS 6.12). NEVER awaited: it must add zero latency to the farmer stream.
   */
  afterTurnSaved?: (tenantId: string, assistantMessageId: string) => void;
  /** Resolves product names mentioned in the answer/sources to product pages (best effort, optional). */
  resolveProducts?: (tenantId: string, texts: string[]) => Promise<Array<{ productId: string; name: string }>>;
}

export interface ChatRejection {
  kind: "rejected";
  status: number;
  body: { error: string; message: string; retryable: boolean; retryAfterSeconds?: number; demo?: boolean };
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

/** Deterministic reply when nothing relevant was retrieved for an information question (no model call). Starts with NO_GROUNDED_ANSWER_TEXT. */
export const NO_CONTEXT_REPLY = `${NO_GROUNDED_ANSWER_TEXT}. Please contact the company or a field officer for advice on this.`;
// F-2705: the same not-found sentence in the script the farmer typed (Urdu, Hindi, Punjabi). Fixed text, no model call.
const NO_CONTEXT_REPLY_UR = "مجھے اس بارے میں ہمارے دستاویزات میں مخصوص معلومات نہیں ملیں۔ اس بارے میں مشورے کے لیے براہ کرم کمپنی یا فیلڈ آفیسر سے رابطہ کریں۔";
const NO_CONTEXT_REPLY_HI = "हमारे दस्तावेज़ों में इस बारे में मुझे विशेष जानकारी नहीं मिली। इस पर सलाह के लिए कृपया कंपनी या फ़ील्ड अधिकारी से संपर्क करें।";
const NO_CONTEXT_REPLY_PA = "ਸਾਡੇ ਦਸਤਾਵੇਜ਼ਾਂ ਵਿੱਚ ਇਸ ਬਾਰੇ ਮੈਨੂੰ ਖਾਸ ਜਾਣਕਾਰੀ ਨਹੀਂ ਮਿਲੀ। ਇਸ ਬਾਰੇ ਸਲਾਹ ਲਈ ਕਿਰਪਾ ਕਰਕੇ ਕੰਪਨੀ ਜਾਂ ਫੀਲਡ ਅਫ਼ਸਰ ਨਾਲ ਸੰਪਰਕ ਕਰੋ।";
/** F-2705: pick the not-found sentence by the script of the farmer's message. */
export function noContextReplyFor(message: string): string {
  if (/[਀-੿]/.test(message)) return NO_CONTEXT_REPLY_PA;
  if (/[ऀ-ॿ]/.test(message)) return NO_CONTEXT_REPLY_HI;
  if (/[؀-ۿ]/.test(message)) return NO_CONTEXT_REPLY_UR;
  return NO_CONTEXT_REPLY;
}

export function isNoGroundedAnswer(text: string): boolean {
  const t = text.trim();
  return t.toLowerCase().startsWith(NO_GROUNDED_ANSWER_TEXT.toLowerCase()) || [NO_CONTEXT_REPLY_UR, NO_CONTEXT_REPLY_HI, NO_CONTEXT_REPLY_PA].some((s) => t.startsWith(s.slice(0, 40)));
}

export interface ChatInput {
  tenantId: string;
  identity: ChatIdentity;
  sessionId: unknown;
  message: unknown;
  /** RAG-2: the tool-using assistant already counted this message against the per-session throttle before falling back. */
  skipThrottle?: boolean;
}

/** Validation + per-session throttle + session/disclaimer check (shared by the plain chatbot and the tool-using assistant). */
export async function preflightChat(
  deps: Pick<ChatDeps, "throttle" | "store" | "monthlyCap">,
  input: ChatInput,
): Promise<ChatRejection | { kind: "ok"; message: string; session: { id: string } }> {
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
  const message = redactPersonalDetails(input.message.trim()); // F-2719: minimised before embedding, the model and storage

  // (b1) per-session throttle, keyed by userId (authenticated) or anonymousId (guest).
  const throttle = input.skipThrottle ? { allowed: true, retryAfterSeconds: 0 } : await deps.throttle(identity.value);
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
  if (deps.monthlyCap) {
    // Fail-open on an infrastructure error: the daily cost cap still bounds spend.
    const cap = await deps.monthlyCap(tenantId).catch(() => ({ allowed: true }));
    if (!cap.allowed) return { kind: "rejected", status: 429, body: { error: "monthly_cap", message: CHAT_MONTHLY_CAP_MESSAGE, retryable: false } };
  }
  return { kind: "ok", message, session: { id: session.id } };
}

export async function runChat(deps: ChatDeps, input: ChatInput): Promise<ChatRejection | ChatAccepted> {
  const { tenantId } = input;
  const pre = await preflightChat(deps, input);
  if (pre.kind === "rejected") return pre;
  const { message, session } = pre;

  // F-3300: an exposure / poisoning emergency gets fixed emergency guidance FIRST: no paid call, not blocked by the daily AI cap.
  const emergency = detectEmergency(message);
  // F-2709: a price or stock question gets the product-page pointer, never a figure from an uploaded document (no model call).
  const priceQuestion = !emergency && isPriceOrStockQuestion(message);

  // (b2) tenant-wide daily cost cap - BEFORE any paid call (embedding included).
  const budget = emergency ? ({ allowed: true } as Awaited<ReturnType<typeof deps.reserveBudget>>) : await deps.reserveBudget(tenantId, ESTIMATED_CHAT_COST_USD);
  if (!budget.allowed)
  {
    const demo = deps.isDemoTenant ? await deps.isDemoTenant(tenantId).catch(() => false) : false;
    if (!demo && budget.message) return { kind: "rejected", status: 429, body: { error: budget.code ?? "daily_cap", message: budget.message, retryable: false } };
    return { kind: "rejected", status: 429, body: demo ? { error: "daily_cap", message: DEMO_AI_CAP_MESSAGE, demo: true, retryable: false } : { error: "daily_cap", message: DAILY_CAP_MESSAGE, retryable: false } };
  }

  let chunks: RetrievedChunk[];
  let system: string;
  let history: Awaited<ReturnType<ChatStore["loadHistory"]>>;
  let opened: Awaited<ReturnType<typeof openStreamWithFallback>>;
  let embedded = false;
  const v2 = deps.ragV2Enabled?.(tenantId) === true;
  try {
    if (emergency) {
      chunks = [];
      system = "";
      history = [];
      opened = { provider: "openai", first: EMERGENCY_REPLY, rest: (async function* () {})()[Symbol.asyncIterator]() };
      console.info("[ai-chat] emergency message: fixed emergency guidance, model not called");
    } else if (priceQuestion) {
      chunks = [];
      system = "";
      history = [];
      opened = { provider: "openai", first: PRICE_STOCK_REPLY, rest: (async function* () {})()[Symbol.asyncIterator]() };
      console.info("[ai-chat] price or stock question: product-page reply, model not called");
    } else {
    // F-2774: the history is loaded first, so a short follow-up is searched together with the question it refers to.
    const [persona, prior] = await Promise.all([deps.store.loadPersona(tenantId), deps.store.loadHistory(tenantId, session.id)]);
    const queryText = followUpQuery(message, prior);
    const embedding = await deps.embed(queryText, tenantId).then((v) => {
      embedded = true; // paid: keep the reservation from here on
      return v;
    });
    let retrieved = await deps.retrieve(tenantId, embedding, {
      query: queryText,
      history: prior,
      embed: (text) => deps.embed(text, tenantId),
      reserveBudget: async (cost) => (await deps.reserveBudget(tenantId, cost)).allowed,
    });
    // Defense in depth: never trust the retriever to be tenant-correct on its own.
    retrieved = retrieved.filter((c) => !!c.id);
    // Closing pass F: zero retrieved chunks + an information question -> deterministic not-found reply, NO model call (no hallucinated doses).
    // Greetings / thanks still reach the model. Same path for v1, hybrid and v2 retrieval (they only differ in deps.retrieve).
    if (shouldShortCircuitNoContext(message, retrieved.length)) {
      chunks = [];
      system = "";
      history = [];
      opened = { provider: "openai", first: noContextReplyFor(message), rest: (async function* () {})()[Symbol.asyncIterator]() };
      console.info("[ai-chat] no retrieved context: deterministic not-found reply, model not called");
    } else {
    // Hard prompt token budget: system+disclaimer, then newest history, then top chunks trimmed to fit.
    const fitted = fitPrompt({ persona, chunks: retrieved, prior, message, promptOptions: v2 ? { citations: true } : undefined });
    if (fitted.droppedHistory || fitted.droppedChunks)
      console.info(`[ai-chat] prompt clipped: history -${fitted.droppedHistory}, chunks -${fitted.droppedChunks}, ~${fitted.tokens} tokens`);
    chunks = fitted.chunks;
    system = fitted.system;
    history = fitted.history;
    opened = await openStreamWithFallback(system, history, deps.stream, deps.fallbackStream);
    // F-3308: the reservation was made at the OpenAI price; when the fallback answers, count the difference against the cap.
    const topUp = fallbackTopUpUsd(opened.provider);
    if (topUp > 0) await deps.reserveBudget(tenantId, topUp).catch(() => undefined);
    if (opened.first === null) throw new Error("empty completion");
    }
    }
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
    // F-240: for amount/rate/mix questions nothing is shown until the numbers are checked against the sources (see below).
    const holdBack = chunks.length > 0 && isDoseQuestion(message);
    if (!holdBack) yield { t: "delta", v: answer };
    let failed = false;
    try {
      for (;;) {
        const n = await rest.next();
        if (n.done) break;
        answer += n.value;
        if (!holdBack) yield { t: "delta", v: n.value };
      }
    } catch (err) {
      failed = true;
      console.error("[ai-chat] stream interrupted", err);
    }

    const grounded = chunks.length > 0 && !isNoGroundedAnswer(answer);
    let used = grounded ? chunks : [];
    if (holdBack && !failed) {
      // The v1 and v2 pipelines both get the check; a held-back answer with a number the sources do not contain is replaced, never shown.
      let ok = true;
      let citedIds: string[] = [];
      try {
        const rep = checkGrounding(answer, chunks, { userMessage: message });
        ok = rep.ok;
        citedIds = rep.citedChunkIds;
      } catch (err) {
        console.error("[ai-chat] dose grounding check error, answer withheld", (err as Error)?.name);
        ok = false;
      }
      if (!ok) {
        console.warn("[ai-chat] dose answer withheld: numbers not found in the cited sources");
        answer = noContextReplyFor(message);
        used = [];
      } else if (v2 && citedIds.length) {
        used = used.filter((c) => citedIds.includes(c.id));
      }
      yield { t: "delta", v: answer };
    }
    if (v2 && used.length && !failed && !holdBack) {
      // rg1 grounding check: cited ids must exist in the retrieved set and numeric claims must appear in the cited text.
      // The text has already been streamed, so a failed check appends a visible caution (and is logged as counts only).
      try {
        const report = checkGrounding(answer, used, { userMessage: message });
        if (!report.ok) {
          console.warn(`[rag-v2] grounding check failed unknownCitations=${report.unknownCitations.length} ungroundedNumbers=${report.ungroundedNumbers.length}`);
          answer += UNVERIFIED_NOTE;
          yield { t: "delta", v: UNVERIFIED_NOTE };
        }
        if (report.citedChunkIds.length) used = used.filter((c) => report.citedChunkIds.includes(c.id));
      } catch (err) {
        console.error("[rag-v2] grounding check error (ignored)", (err as Error)?.name);
      }
    }
    // F-3331: a fixed label-check line is added in code to any answer that states an amount, so a screenshot never travels without it.
    if (!failed && !isNoGroundedAnswer(answer) && needsDoseFooter(answer)) {
      answer += DOSE_FOOTER;
      yield { t: "delta", v: DOSE_FOOTER };
    }
    const sourceChunkIds = used.map((c) => c.id);
    let savedMessageId: string | undefined;
    try {
      // SD-306 / SRS 6.5 step 6: a stream that broke mid-answer is a partial answer; never store it as a complete turn.
      const assistantMessageId = failed ? undefined : await deps.store.saveTurn(tenantId, sessionRowId, message, answer, sourceChunkIds);
      if (assistantMessageId) savedMessageId = assistantMessageId;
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
      for (const c of used)
        if (!seen.has(c.documentId))
          seen.set(c.documentId, v2 && c.title ? citationLabel({ title: c.title, pageStart: c.pageStart, pageEnd: c.pageEnd }) : c.documentName);
      yield { t: "sources", v: [...seen].map(([documentId, name]) => ({ documentId, name })) };
    }
    if (deps.resolveProducts) {
      // F-2710: the answer text only; document file names (e.g. "Roundup safety.pdf") are not product recommendations.
      const links = await deps.resolveProducts(tenantId, [answer, ...(priceQuestion ? [message] : [])]).catch(() => []);
      if (links.length) yield { t: "products", v: links };
    }
    yield { t: "done", ...(savedMessageId ? { messageId: savedMessageId } : {}) };
  }

  return { kind: "stream", events: events() };
}

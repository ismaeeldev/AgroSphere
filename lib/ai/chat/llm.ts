import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { EMBEDDING_MODEL } from "./constants";
import { NonRetryableAiError, callWithPolicy, classifyVendorError, type RetryOptions } from "@/lib/ai/resilience";
import { VENDOR_POLICIES } from "@/lib/ai/vendor-policies";

// Vendor isolation for the chatbot (PROJECT-STATE: OpenAI primary, Anthropic automatic fallback for chat
// COMPLETION only; OpenAI is the sole embeddings provider). Everything the pipeline needs is expressed as
// the small function types below so tests inject fakes and never reach a paid API.
//
// Resilience (lib/ai/resilience): every vendor call runs under callWithPolicy with its OWN breaker key
// (openai-embeddings / openai-chat / anthropic-chat). SDK-level retries are disabled (maxRetries: 0) so retries
// are never doubled. Streaming: retry/timeout cover ONLY opening the stream and the first delta; once a delta has
// been handed to the caller nothing is ever retried (it would duplicate text on the farmer's screen).

export interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

export type EmbedFn = (text: string) => Promise<number[]>;
/** Resolves once the vendor has accepted the request AND produced its first delta; the iterable yields text deltas. */
export type Streamer = (system: string, history: LlmMessage[]) => Promise<AsyncIterable<string>>;

export type ChatProvider = "openai" | "anthropic";

export const CHAT_MODEL = process.env.CHAT_MODEL || "gpt-4o-mini";
export const ANTHROPIC_CHAT_MODEL = process.env.ANTHROPIC_CHAT_MODEL || "claude-haiku-4-5";
const MAX_OUTPUT_TOKENS = 600;
const REQUEST_TIMEOUT_MS = 30_000;

let openaiClient: OpenAI | null = null;
function openai(): OpenAI {
  const key = process.env.OPENAI_API_KEY;
  if (!key || key === "your_openai_api_key_here")
    throw new NonRetryableAiError("OPENAI_API_KEY is not configured", { code: "ai_misconfigured", httpStatus: 503, vendor: "openai" });
  // maxRetries: 0 - retries are owned by callWithPolicy.
  openaiClient ??= new OpenAI({ apiKey: key, timeout: REQUEST_TIMEOUT_MS, maxRetries: 0 });
  return openaiClient;
}

// ---- test seams (fake clients / fake sleep; unused in production) ------------------------------------
let policyExtra: Partial<RetryOptions> = {};
let injectedOpenAi: OpenAI | null = null;
let injectedAnthropic: Anthropic | null = null;
export function __setLlmTestHooks(h: { extra?: Partial<RetryOptions>; openai?: unknown; anthropic?: unknown } | null): void {
  policyExtra = h?.extra ?? {};
  injectedOpenAi = (h?.openai as OpenAI) ?? null;
  injectedAnthropic = (h?.anthropic as Anthropic) ?? null;
}
const oa = (): OpenAI => injectedOpenAi ?? openai();

export const embedWithOpenAi: EmbedFn = (text) =>
  callWithPolicy(
    VENDOR_POLICIES.embeddings,
    async (signal) => {
      const res = await oa().embeddings.create({ model: EMBEDDING_MODEL, input: text }, { signal });
      return res.data[0].embedding;
    },
    policyExtra,
  );

/**
 * Pulls the first delta INSIDE the policy (timeout = time-to-first-token; failures retry/fall back), then returns an
 * iterable that yields it followed by the rest. After this returns, the policy is finished: the remainder is
 * never retried.
 */
async function firstDeltaThenRest(source: AsyncIterable<string>): Promise<AsyncIterable<string>> {
  const it = source[Symbol.asyncIterator]();
  const first = await it.next();
  return (async function* () {
    if (first.done) return;
    yield first.value;
    for (;;) {
      const n = await it.next();
      if (n.done) return;
      yield n.value;
    }
  })();
}

export const openAiStreamer: Streamer = (system, history) =>
  callWithPolicy(
    VENDOR_POLICIES.chat,
    async (signal) => {
      const stream = await oa().chat.completions.create(
        {
          model: CHAT_MODEL,
          stream: true,
          temperature: 0.3,
          max_tokens: MAX_OUTPUT_TOKENS,
          messages: [{ role: "system", content: system }, ...history],
        },
        { signal },
      );
      return firstDeltaThenRest(
        (async function* () {
          for await (const part of stream) {
            const delta = part.choices[0]?.delta?.content;
            if (delta) yield delta;
          }
        })(),
      );
    },
    policyExtra,
  );

export const anthropicStreamer: Streamer = (system, history) =>
  callWithPolicy(
    VENDOR_POLICIES.anthropicChat,
    async (signal) => {
      let client = injectedAnthropic;
      if (!client) {
        const key = process.env.ANTHROPIC_API_KEY;
        if (!key)
          throw new NonRetryableAiError("ANTHROPIC_API_KEY is not configured", { code: "ai_misconfigured", httpStatus: 503, vendor: "anthropic" });
        client = new Anthropic({ apiKey: key, timeout: REQUEST_TIMEOUT_MS, maxRetries: 0 });
      }
      const stream = await client.messages.create(
        { model: ANTHROPIC_CHAT_MODEL, max_tokens: MAX_OUTPUT_TOKENS, system, messages: history, stream: true },
        { signal },
      );
      return firstDeltaThenRest(
        (async function* () {
          for await (const ev of stream) {
            if (ev.type === "content_block_delta" && ev.delta.type === "text_delta" && ev.delta.text) yield ev.delta.text;
          }
        })(),
      );
    },
    policyExtra,
  );

/**
 * Should we try the other vendor after this primary failure? Yes for retryable/timeout/open-breaker failures and
 * for vendor-specific problems (our key/quota with that vendor, unrecognised failure). No for errors the fallback
 * would hit identically (invalid request, content too large) or a caller abort.
 */
export function shouldFallBack(err: unknown): boolean {
  const e = classifyVendorError(err);
  if (e.retryable || e.code === "ai_circuit_open" || e.code === "ai_timeout") return true;
  return e.code === "ai_misconfigured" || e.code === "ai_budget_exhausted" || e.code === "ai_unknown" || e.code === "ai_not_found";
}

/**
 * Opens a stream from the primary vendor; on a definitive failure BEFORE the first delta (after the primary's own
 * retries/timeout, or an open breaker) retries the SAME prompt against the fallback. The system prompt
 * (disclaimer, grounding rules) is identical for both. Returns the first delta already pulled so the caller can
 * fail cleanly (JSON error) before committing to a streaming 200. Nothing here re-opens a stream after a delta was
 * delivered. The final failure is thrown as a classified AiError.
 */
export async function openStreamWithFallback(
  system: string,
  history: LlmMessage[],
  primary: Streamer,
  fallback: Streamer | null,
): Promise<{ provider: ChatProvider; first: string | null; rest: AsyncIterator<string> }> {
  const attempts: Array<[ChatProvider, Streamer]> = [["openai", primary]];
  if (fallback) attempts.push(["anthropic", fallback]);
  let lastErr: unknown;
  for (const [provider, streamer] of attempts) {
    try {
      const it = (await streamer(system, history))[Symbol.asyncIterator]();
      const first = await it.next();
      console.info(`[ai-chat] answered by ${provider}`);
      return { provider, first: first.done ? null : first.value, rest: it };
    } catch (err) {
      lastErr = err;
      console.error(`[ai-chat] ${provider} completion failed (${classifyVendorError(err, { vendor: provider }).code})`);
      if (!shouldFallBack(err)) break;
    }
  }
  throw classifyVendorError(lastErr ?? new Error("llm_failed"), { vendor: "openai" });
}

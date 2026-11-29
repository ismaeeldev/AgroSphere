import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { EMBEDDING_MODEL } from "./constants";
import { callWithPolicy, classifyVendorError, type RetryOptions } from "@/lib/ai/resilience";
import { VENDOR_POLICIES } from "@/lib/ai/vendor-policies";
import { aiCtx, getProviderKey, noteProviderFailure, recordCall } from "@/lib/ai/byok/context";
import { byokEnforced, type KeySource } from "@/lib/ai/keys";
import { getTrialSettings } from "@/lib/ai/byok/trial-settings";
import { getTenantAiSettings } from "@/lib/ai/byok/tenant-settings";
import { DEFAULT_CHAT_MODEL, isAllowedChatModel } from "@/lib/ai/byok/models";
import { costMicro, priceFor } from "@/lib/ai/byok/prices";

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
/** Input-side worst-case used for reservations: the prompt token budget (lib/ai/chat/prompt-budget.ts, default 6000). */
const PROMPT_INPUT_ESTIMATE = Number(process.env.CHAT_PROMPT_TOKEN_BUDGET) || 6000;
const REQUEST_TIMEOUT_MS = 30_000;

// Keys come ONLY from the resolver (lib/ai/keys.ts, R-1/R-2). maxRetries: 0 - retries are owned by callWithPolicy.
async function oaClient(): Promise<{ client: OpenAI; source: KeySource }> {
  if (injectedOpenAi) return { client: injectedOpenAi, source: "platform_legacy" };
  const k = await getProviderKey("openai");
  return { client: new OpenAI({ apiKey: k.key, timeout: REQUEST_TIMEOUT_MS, maxRetries: 0 }), source: k.source };
}
async function anthropicClient(): Promise<{ client: Anthropic; source: KeySource }> {
  if (injectedAnthropic) return { client: injectedAnthropic, source: "platform_legacy" };
  const k = await getProviderKey("anthropic");
  return { client: new Anthropic({ apiKey: k.key, timeout: REQUEST_TIMEOUT_MS, maxRetries: 0 }), source: k.source };
}

/** Model and output cap for this call: trial/demo/legacy keep the configured cheap default; an own key may pick an allowed model. */
async function modelAndCap(provider: "openai" | "anthropic", source: KeySource, base: number): Promise<{ model: string; maxOut: number }> {
  if (provider === "anthropic") return { model: ANTHROPIC_CHAT_MODEL, maxOut: base };
  if (!byokEnforced()) return { model: CHAT_MODEL, maxOut: base };
  if (source === "trial") {
    const t = await getTrialSettings();
    return { model: DEFAULT_CHAT_MODEL, maxOut: Math.min(base, t.maxOutputTokens) };
  }
  if (source === "tenant") {
    const id = aiCtx()?.tenantId;
    const s = id ? await getTenantAiSettings(id).catch(() => null) : null;
    return { model: s?.chatModel && isAllowedChatModel(s.chatModel) ? s.chatModel : CHAT_MODEL, maxOut: Math.min(base, s?.maxOutputTokens ?? base) };
  }
  return { model: CHAT_MODEL, maxOut: base };
}

/** Worst-case micro-USD of one call (input estimate + max output at the snapshot price); 0 when the model is unpriced. */
function worstCase(provider: "openai" | "anthropic", model: string, inputTokens: number, maxOut: number): number {
  const p = priceFor(provider, model);
  return (p && costMicro(p, { inputTokens, outputTokens: maxOut, cachedTokens: 0 })) || 0;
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

export const embedWithOpenAi: EmbedFn = (text) =>
  callWithPolicy(
    VENDOR_POLICIES.chatEmbeddings,
    async (signal) => {
      const { client, source } = await oaClient();
      const res = await client.embeddings.create({ model: EMBEDDING_MODEL, input: text }, { signal });
      recordCall({ provider: "openai", model: EMBEDDING_MODEL, feature: "embedding", source, usage: res.usage ? { inputTokens: res.usage.prompt_tokens, outputTokens: 0, cachedTokens: 0 } : null });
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
    try {
      yield first.value;
      for (;;) {
        const n = await it.next();
        if (n.done) return;
        yield n.value;
      }
    } finally {
      // A consumer that stops early (client abort) must close the source so its usage recorder runs (unmeasured, R-17).
      await it.return?.(undefined);
    }
  })();
}

export const openAiStreamer: Streamer = (system, history) =>
  callWithPolicy(
    VENDOR_POLICIES.chat,
    async (signal) => {
      const { client, source } = await oaClient();
      const { model, maxOut } = await modelAndCap("openai", source, MAX_OUTPUT_TOKENS);
      const ctx = aiCtx();
      const stream = await client.chat.completions.create(
        {
          model,
          stream: true,
          ...(byokEnforced() ? { stream_options: { include_usage: true } } : {}),
          temperature: 0.3,
          max_tokens: maxOut,
          messages: [{ role: "system", content: system }, ...history],
        },
        { signal },
      );
      const reserved = worstCase("openai", model, PROMPT_INPUT_ESTIMATE, maxOut);
      return firstDeltaThenRest(
        (async function* () {
          let usage: { inputTokens: number; outputTokens: number; cachedTokens: number } | null = null;
          let finished = false;
          try {
            for await (const part of stream) {
              if (part.usage) usage = { inputTokens: part.usage.prompt_tokens, outputTokens: part.usage.completion_tokens, cachedTokens: part.usage.prompt_tokens_details?.cached_tokens ?? 0 };
              const delta = part.choices[0]?.delta?.content;
              if (delta) yield delta;
            }
            finished = true;
          } finally {
            // An aborted or truncated stream never delivers the usage chunk: recorded as unmeasured, reservation kept (R-17).
            recordCall({ provider: "openai", model, feature: "chat", source, usage, reservedMicro: reserved }, ctx);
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
      const { client, source } = await anthropicClient();
      const { model, maxOut } = await modelAndCap("anthropic", source, MAX_OUTPUT_TOKENS);
      const ctx = aiCtx();
      const stream = await client.messages.create({ model, max_tokens: maxOut, system, messages: history, stream: true }, { signal });
      const reserved = worstCase("anthropic", model, PROMPT_INPUT_ESTIMATE, maxOut);
      return firstDeltaThenRest(
        (async function* () {
          let inTok: number | null = null;
          let outTok: number | null = null;
          let cached = 0;
          let finished = false;
          try {
            for await (const ev of stream) {
              if (ev.type === "message_start") {
                inTok = ev.message.usage?.input_tokens ?? null;
                cached = ev.message.usage?.cache_read_input_tokens ?? 0;
              }
              if (ev.type === "message_delta" && ev.usage?.output_tokens !== undefined) outTok = ev.usage.output_tokens;
              if (ev.type === "content_block_delta" && ev.delta.type === "text_delta" && ev.delta.text) yield ev.delta.text;
            }
            finished = true;
          } finally {
            const usage = inTok !== null && outTok !== null ? { inputTokens: inTok + cached, outputTokens: outTok, cachedTokens: cached } : null;
            recordCall({ provider: "anthropic", model, feature: "chat", source, usage, reservedMicro: reserved }, ctx);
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
      if (first.done && provider !== attempts[attempts.length - 1][0]) {
        // An empty completion (e.g. a content-filtered or zero-token answer) is a failure to answer: try the fallback vendor.
        lastErr = new Error("empty completion");
        console.error(`[ai-chat] ${provider} returned an empty completion`);
        continue;
      }
      console.info(`[ai-chat] answered by ${provider}`);
      return { provider, first: first.done ? null : first.value, rest: it };
    } catch (err) {
      if (!(provider !== attempts[0][0] && (err as { noKey?: boolean })?.noKey === true)) lastErr = err; // a missing fallback key must not mask the primary failure
      noteProviderFailure(provider, err);
      console.error(`[ai-chat] ${provider} completion failed (${classifyVendorError(err, { vendor: provider }).code})`);
      if (!shouldFallBack(err)) break;
    }
  }
  throw classifyVendorError(lastErr ?? new Error("llm_failed"), { vendor: "openai" });
}

// ---------------------------------------------------------------------------------------------------------------------
// RAG-2: native tool calling (OpenAI chat.completions `tools`, Anthropic messages `tools`) behind ONE provider-neutral
// function type, so the bounded loop in lib/ai/tools/loop.ts is vendor-free and tests inject a fake. One call = one
// model turn (no streaming: the loop needs the complete tool_calls; the final answer is then streamed to the farmer as
// NDJSON deltas by the service). Each call runs under callWithPolicy with the SAME breaker keys as the plain chatbot
// (openai-chat / anthropic-chat), a per-call timeout and NO internal retries: the loop owns the 25 s budget.
// ---------------------------------------------------------------------------------------------------------------------

export interface AgentToolCall {
  id: string;
  name: string;
  /** Raw JSON text exactly as the model produced it (validated later, never trusted). */
  rawArgs: string;
}

export type AgentMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: AgentToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface AgentToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AgentLlmRequest {
  system: string;
  messages: AgentMessage[];
  /** null = no tools offered (the forced-final turn). */
  tools: AgentToolSpec[] | null;
  signal: AbortSignal;
  timeoutMs: number;
  /** First turn of a farmer question: the model must call a tool (never answer agronomy from memory). */
  requireTool?: boolean;
}

export interface AgentLlmTurn {
  text: string;
  toolCalls: AgentToolCall[];
  usage: { inputTokens: number; outputTokens: number };
  provider: ChatProvider;
}

export type AgentLlm = (req: AgentLlmRequest) => Promise<AgentLlmTurn>;

const AGENT_MAX_OUTPUT_TOKENS = 500;

function agentPolicy(base: typeof VENDOR_POLICIES.chat, timeoutMs: number) {
  return { ...base, timeoutMs, retries: 0, maxElapsedMs: timeoutMs + 500 };
}

export function toOpenAiMessages(system: string, messages: AgentMessage[]) {
  const out: Array<Record<string, unknown>> = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") out.push({ role: "user", content: m.content });
    else if (m.role === "assistant")
      out.push({
        role: "assistant",
        content: m.content || null,
        ...(m.toolCalls?.length
          ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.rawArgs } })) }
          : {}),
      });
    else out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
  }
  return out;
}

export const openAiAgentLlm: AgentLlm = (req) =>
  callWithPolicy(
    agentPolicy(VENDOR_POLICIES.chat, req.timeoutMs),
    async (signal) => {
      const { client, source } = await oaClient();
      const { model, maxOut } = await modelAndCap("openai", source, AGENT_MAX_OUTPUT_TOKENS);
      const res = await client.chat.completions.create(
        {
          model,
          temperature: 0.2,
          max_tokens: maxOut,
          messages: toOpenAiMessages(req.system, req.messages) as never,
          ...(req.tools?.length
            ? {
                tools: req.tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } })),
                tool_choice: (req.requireTool ? "required" : "auto") as "required" | "auto",
                parallel_tool_calls: false,
              }
            : {}),
        },
        { signal },
      );
      recordCall({ provider: "openai", model, feature: "tools", source, usage: res.usage ? { inputTokens: res.usage.prompt_tokens, outputTokens: res.usage.completion_tokens, cachedTokens: res.usage.prompt_tokens_details?.cached_tokens ?? 0 } : null, reservedMicro: worstCase("openai", model, PROMPT_INPUT_ESTIMATE, maxOut) });
      const msg = res.choices[0]?.message;
      const toolCalls: AgentToolCall[] = [];
      for (const c of msg?.tool_calls ?? []) {
        if (c.type === "function") toolCalls.push({ id: c.id, name: c.function.name, rawArgs: c.function.arguments ?? "" });
      }
      return {
        text: msg?.content ?? "",
        toolCalls,
        usage: { inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 },
        provider: "openai" as const,
      };
    },
    { ...policyExtra, signal: req.signal },
  );

export function toAnthropicMessages(messages: AgentMessage[]) {
  const out: Array<{ role: "user" | "assistant"; content: unknown }> = [];
  for (const m of messages) {
    if (m.role === "user") out.push({ role: "user", content: m.content });
    else if (m.role === "assistant") {
      const blocks: unknown[] = [];
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const c of m.toolCalls ?? []) {
        let input: unknown = {};
        try {
          input = JSON.parse(c.rawArgs || "{}");
        } catch {
          input = {};
        }
        blocks.push({ type: "tool_use", id: c.id, name: c.name, input: input && typeof input === "object" ? input : {} });
      }
      out.push({ role: "assistant", content: blocks.length ? blocks : m.content || "..." });
    } else {
      const block = { type: "tool_result", tool_use_id: m.toolCallId, content: m.content };
      const last = out[out.length - 1];
      if (last && last.role === "user" && Array.isArray(last.content)) (last.content as unknown[]).push(block);
      else out.push({ role: "user", content: [block] });
    }
  }
  return out;
}

export const anthropicAgentLlm: AgentLlm = (req) =>
  callWithPolicy(
    agentPolicy(VENDOR_POLICIES.anthropicChat, req.timeoutMs),
    async (signal) => {
      const { client, source } = await anthropicClient();
      const { model, maxOut } = await modelAndCap("anthropic", source, AGENT_MAX_OUTPUT_TOKENS);
      const res = await client.messages.create(
        {
          model,
          max_tokens: maxOut,
          system: req.system,
          messages: toAnthropicMessages(req.messages) as never,
          ...(req.tools?.length
            ? {
                tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as never })),
                ...(req.requireTool ? { tool_choice: { type: "any" as const } } : {}),
              }
            : {}),
        },
        { signal },
      );
      recordCall({ provider: "anthropic", model, feature: "tools", source, usage: res.usage ? { inputTokens: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0), outputTokens: res.usage.output_tokens, cachedTokens: res.usage.cache_read_input_tokens ?? 0 } : null, reservedMicro: worstCase("anthropic", model, PROMPT_INPUT_ESTIMATE, maxOut) });
      let text = "";
      const toolCalls: AgentToolCall[] = [];
      for (const b of res.content) {
        if (b.type === "text") text += b.text;
        else if (b.type === "tool_use") toolCalls.push({ id: b.id, name: b.name, rawArgs: JSON.stringify(b.input ?? {}) });
      }
      return { text, toolCalls, usage: { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 }, provider: "anthropic" as const };
    },
    { ...policyExtra, signal: req.signal },
  );

/**
 * One model turn with provider fallback: OpenAI first, then Anthropic when configured and the failure is
 * vendor-specific / transient (same rule as the plain chatbot's shouldFallBack). Errors of the final attempt propagate.
 */
export function withAgentFallback(primary: AgentLlm, fallback: AgentLlm | null): AgentLlm {
  return async (req) => {
    try {
      return await primary(req);
    } catch (err) {
      if (!fallback || req.signal.aborted || !shouldFallBack(err)) throw err;
      noteProviderFailure("openai", err);
      console.error(`[ai-agent] openai turn failed (${classifyVendorError(err, { vendor: "openai" }).code}); trying anthropic`);
      return fallback(req);
    }
  };
}

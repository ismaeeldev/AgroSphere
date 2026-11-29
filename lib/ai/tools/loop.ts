import type { AgentLlm, AgentMessage, LlmMessage } from "@/lib/ai/chat/llm";
import { classifyVendorError } from "@/lib/ai/resilience";
import { costOfUsage, estimateNextCall } from "./cost";
import { executeToolCall, toolSpecs } from "./registry";
import type { ToolContext, ToolName, ToolSideEffects } from "./types";

// The hand-written, BOUNDED tool loop (no framework). One call to runAgentLoop = one farmer turn.
//
//   model turn -> (tool calls?) -> run them (validated, tenant-scoped, read-only) -> feed wrapped results back -> ...
//
// Hard limits (all enforced here, all tested with a fake LLM):
//   - at most MAX_TOOL_STEPS rounds that execute tools; after that the model gets one more turn WITHOUT tools and must answer
//   - at most MAX_CALLS_PER_STEP tool calls executed per round (extra calls get a protocol-valid "too many" error result)
//   - TOTAL_BUDGET_MS wall clock for the whole loop (25 s, inside the route's 30 s ceiling), each call gets what is left
//   - every model call is pre-authorised by the cost gate (reservation / settlement lives in the service) and settled after
// Any failure throws AgentFallback: the service then answers with the CURRENT chatbot instead. Nothing is streamed
// to the farmer until the loop has finished, so a fallback is always seamless.

export const MAX_TOOL_STEPS = 3;
export const MAX_CALLS_PER_STEP = 3;
export const TOTAL_BUDGET_MS = 25_000;
export const PER_CALL_TIMEOUT_MS = 12_000;
const MIN_CALL_MS = 1_500;
export const MAX_ANSWER_CHARS = 4_000;

export type AgentFallbackReason = "timeout" | "budget" | "llm_error" | "empty_answer" | "aborted";

export class AgentFallback extends Error {
  constructor(
    public readonly reason: AgentFallbackReason,
    detail?: string,
  ) {
    super(`agent fallback: ${reason}${detail ? ` (${detail})` : ""}`);
    this.name = "AgentFallback";
  }
}

export interface CostGate {
  /** May one more model call (worst case `estimateUsd`) start? false = the cost cap is reached. */
  beforeCall(estimateUsd: number): Promise<boolean>;
  /** Actual spend of a finished call (tokens priced) or a paid tool (embedding). */
  spent(usd: number): void;
}

export interface LoopInput {
  llm: AgentLlm;
  system: string;
  history: LlmMessage[];
  message: string;
  ctx: ToolContext;
  enabled: readonly ToolName[];
  cost: CostGate;
  signal?: AbortSignal;
  now?: () => number;
  limits?: Partial<{ maxToolSteps: number; totalBudgetMs: number; perCallTimeoutMs: number }>;
}

export interface LoopResult {
  text: string;
  steps: number;
  toolsUsed: ToolName[];
  toolRuns: Array<{ name: string; ok: boolean; reason?: string }>;
  /** F-3305: the (sanitised) outputs of the tools that succeeded, for checking the final answer's numbers. */
  toolOutputs: string[];
  chunkIds: string[];
  sources: Array<{ documentId: string; name: string }>;
  products: Array<{ productId: string; name: string }>;
  modelCalls: number;
  loginPrompted: boolean;
  provider: "openai" | "anthropic";
}

/** Final-answer validation: plain text only, bounded, no leaked tool envelopes. */
export function validateAnswer(raw: string): string | null {
  const cleaned = raw
    .replace(/<\/?tool_result[^>]*>/gi, "")
    // The model must never invent links (it once wrote https://yourstore.com/...): the widget shows real product links itself.
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]*\)/gi, "$1")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_ANSWER_CHARS);
}

function promptChars(system: string, messages: AgentMessage[]): number {
  let n = system.length;
  for (const m of messages) n += m.content.length + (m.role === "assistant" ? (m.toolCalls ?? []).reduce((s, c) => s + c.rawArgs.length + 40, 0) : 0);
  return n;
}

export async function runAgentLoop(input: LoopInput): Promise<LoopResult> {
  const now = input.now ?? Date.now;
  const maxSteps = input.limits?.maxToolSteps ?? MAX_TOOL_STEPS;
  const totalMs = input.limits?.totalBudgetMs ?? TOTAL_BUDGET_MS;
  const perCallMs = input.limits?.perCallTimeoutMs ?? PER_CALL_TIMEOUT_MS;
  const started = now();
  const specs = toolSpecs(input.enabled);
  const messages: AgentMessage[] = [...input.history.map((m): AgentMessage => ({ role: m.role, content: m.content })), { role: "user", content: input.message }];

  const result: LoopResult = {
    text: "",
    steps: 0,
    toolsUsed: [],
    toolRuns: [],
    toolOutputs: [],
    chunkIds: [],
    sources: [],
    products: [],
    modelCalls: 0,
    loginPrompted: false,
    provider: "openai",
  };
  const seenChunks = new Set<string>();
  const seenDocs = new Set<string>();
  const seenProducts = new Set<string>();
  const absorb = (fx: ToolSideEffects) => {
    for (const id of fx.chunkIds ?? []) if (!seenChunks.has(id)) {
        seenChunks.add(id);
        result.chunkIds.push(id);
      }
    for (const s of fx.sources ?? []) if (!seenDocs.has(s.documentId)) {
        seenDocs.add(s.documentId);
        result.sources.push(s);
      }
    for (const p of fx.products ?? []) if (!seenProducts.has(p.productId)) {
        seenProducts.add(p.productId);
        result.products.push(p);
      }
  };

  for (;;) {
    if (input.signal?.aborted) throw new AgentFallback("aborted");
    const remaining = totalMs - (now() - started);
    if (remaining < MIN_CALL_MS) throw new AgentFallback("timeout", "no time left for another model call");
    const forceFinal = result.steps >= maxSteps || specs.length === 0;

    // Cost gate BEFORE the paid call.
    const allowed = await input.cost.beforeCall(estimateNextCall(result.provider, promptChars(input.system, messages)));
    if (!allowed) throw new AgentFallback("budget");

    const callSignal = AbortSignal.any([AbortSignal.timeout(remaining), ...(input.signal ? [input.signal] : [])]);
    let turn;
    try {
      // Enforced HERE as well as by the client: a model call that ignores its AbortSignal must still end at the deadline.
      let onAbort: (() => void) | undefined;
      const deadline = new Promise<never>((_, reject) => {
        onAbort = () => reject(new AgentFallback("timeout", "model call exceeded the turn budget"));
        if (callSignal.aborted) onAbort();
        else callSignal.addEventListener("abort", onAbort, { once: true });
      });
      try {
        turn = await Promise.race([
          input.llm({
            system: input.system,
            messages,
            tools: forceFinal ? null : specs,
            requireTool: !forceFinal && result.modelCalls === 0,
            signal: callSignal,
            timeoutMs: Math.max(MIN_CALL_MS, Math.min(perCallMs, remaining)),
          }),
          deadline,
        ]);
      } finally {
        if (onAbort) callSignal.removeEventListener("abort", onAbort);
      }
    } catch (err) {
      if (err instanceof AgentFallback) throw err;
      if (input.signal?.aborted) throw new AgentFallback("aborted");
      const code = classifyVendorError(err).code;
      throw new AgentFallback(code === "ai_timeout" || callSignal.aborted ? "timeout" : "llm_error", code);
    }
    result.modelCalls++;
    result.provider = turn.provider;
    input.cost.spent(costOfUsage(turn.provider, turn.usage));

    if (forceFinal || turn.toolCalls.length === 0) {
      const text = validateAnswer(turn.text);
      if (!text) throw new AgentFallback("empty_answer");
      result.text = text;
      return result;
    }

    // A tool round: record the assistant turn (with ALL its calls, so every call id gets a result) then run the first few.
    result.steps++;
    messages.push({ role: "assistant", content: turn.text.slice(0, 500), toolCalls: turn.toolCalls });
    let ran = 0;
    for (const call of turn.toolCalls) {
      if (ran >= MAX_CALLS_PER_STEP) {
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: '<tool_result tool="unknown" trust="untrusted-data">{"error":"Too many tool calls in one step; ask again if needed."}</tool_result>' });
        continue;
      }
      ran++;
      const run = await executeToolCall(input.ctx, input.enabled, { name: call.name, rawArgs: call.rawArgs }, { timeoutMs: Math.max(300, Math.min(8_000, totalMs - (now() - started) - MIN_CALL_MS - 200)) });
      result.toolRuns.push({ name: call.name, ok: run.ok, reason: run.reason });
      if (run.ok) {
        absorb(run.effects);
        result.toolOutputs.push(run.modelText);
        if (!result.toolsUsed.includes(call.name as ToolName)) result.toolsUsed.push(call.name as ToolName);
      }
      if (run.loginRequired) result.loginPrompted = true;
      if (run.paidCostUsd > 0) input.cost.spent(run.paidCostUsd);
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: run.modelText });
    }
  }
}

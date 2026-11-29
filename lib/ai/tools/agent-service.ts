import { DAILY_CAP_MESSAGE } from "@/lib/ai/chat/constants";
import { detectEmergency } from "@/lib/ai/chat/emergency";
import type { AgentLlm } from "@/lib/ai/chat/llm";
import { UNVERIFIED_NOTE, ungroundedAgainstTexts } from "@/lib/rag/grounding";
import { isDoseQuestion, needsDoseFooter, DOSE_FOOTER } from "@/lib/ai/chat/dose-question";
import { NO_CONTEXT_REPLY, isNoGroundedAnswer, preflightChat, runChat, type ChatAccepted, type ChatDeps, type ChatEvent, type ChatInput, type ChatRejection } from "@/lib/ai/chat/service";
import { DEMO_AI_CAP_MESSAGE } from "@/lib/demo/constants";
import { buildAgentSystemPrompt } from "./agent-prompt";
import { AGENT_RESERVE_USD, toMicro } from "./cost";
import { AgentFallback, runAgentLoop, type CostGate, type LoopResult } from "./loop";
import { enabledToolNames } from "./registry";

// RAG-2 - the tool-using assistant behind the per-tenant flag. runChatWithAgent is a drop-in for runChat:
//   flag OFF / no model client / ANY agent failure (error, timeout, step-cost limit, empty answer)  ->  runChat (the CURRENT chatbot)
//   flag ON and the loop succeeds                                                                  ->  same NDJSON events, tool-grounded
// The per-session throttle is counted ONCE (preflight), the tenant daily cap is reserved once up front and settled to the
// real token cost at the end (the unused part is released), and a mid-loop cost-cap refusal falls back to the current chatbot,
// whose own reservation then yields the normal "daily limit reached" answer if the tenant really is capped.

export interface AgentChatDeps extends ChatDeps {
  agentLlm: AgentLlm | null;
  /** Test seam: overrides the loop limits. */
  loopLimits?: Parameters<typeof runAgentLoop>[0]["limits"];
}

function chunkText(text: string, size = 48): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + size);
    if (end < text.length) {
      const sp = text.lastIndexOf(" ", end);
      if (sp > i + size / 2) end = sp + 1;
    }
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
}

class Gate implements CostGate {
  private reserved = 0;
  private spentUsd = 0;
  constructor(
    private readonly deps: ChatDeps,
    private readonly tenantId: string,
  ) {}
  refusal: { message?: string; code?: string } = {};
  async open(): Promise<boolean> {
    const r = await this.deps.reserveBudget(this.tenantId, AGENT_RESERVE_USD);
    if (r.allowed) this.reserved = AGENT_RESERVE_USD;
    else this.refusal = { message: r.message, code: r.code };
    return r.allowed;
  }
  async beforeCall(estimateUsd: number): Promise<boolean> {
    const need = this.spentUsd + estimateUsd - this.reserved;
    if (need <= 0) return true;
    const r = await this.deps.reserveBudget(this.tenantId, need);
    if (r.allowed) this.reserved += need;
    return r.allowed;
  }
  spent(usd: number): void {
    this.spentUsd += usd;
  }
  get totalSpent(): number {
    return this.spentUsd;
  }
  /** Reconciles the reservation with the real spend: give back the unused part; take the overshoot (best effort). */
  async settle(): Promise<void> {
    const delta = this.reserved - this.spentUsd;
    try {
      if (delta > 0.000001) await this.deps.releaseBudget?.(this.tenantId, delta);
      else if (delta < -0.000001) await this.deps.reserveBudget(this.tenantId, -delta);
    } catch (err) {
      console.error("[ai-agent] cost settle failed (reservation stays counted)", (err as Error)?.message);
    }
    this.reserved = this.spentUsd;
  }
}

async function dailyCapRejection(deps: ChatDeps, tenantId: string, refusal: { message?: string; code?: string } = {}): Promise<ChatRejection> {
  const demo = deps.isDemoTenant ? await deps.isDemoTenant(tenantId).catch(() => false) : false;
  if (!demo && refusal.message) return { kind: "rejected", status: 429, body: { error: refusal.code ?? "daily_cap", message: refusal.message, retryable: false } };
  return {
    kind: "rejected",
    status: 429,
    body: demo ? { error: "daily_cap", message: DEMO_AI_CAP_MESSAGE, demo: true, retryable: false } : { error: "daily_cap", message: DAILY_CAP_MESSAGE, retryable: false },
  };
}

const LOGIN_NOTE = "\n\nPlease log in to your account first, then ask again, so I can show your own orders.";

/** F-3307 (pure): true when knowledge search was the ONLY tool used, it returned no passages, and the model still wrote a substantive answer. */
export function refusesEmptyKnowledge(toolsUsed: readonly string[], chunkIds: readonly string[], answer: string): boolean {
  if (toolsUsed.length === 0 || !toolsUsed.every((t) => t === "search_documents")) return false;
  if (chunkIds.length > 0) return false;
  return !isNoGroundedAnswer(answer) && answer.trim().length > 0;
}

export async function runChatWithAgent(deps: AgentChatDeps, input: ChatInput): Promise<ChatRejection | ChatAccepted> {
  const { tenantId, identity } = input;
  let cfg: Awaited<ReturnType<NonNullable<ChatDeps["store"]["loadAgentConfig"]>>> | null = null;
  try {
    cfg = (await deps.store.loadAgentConfig?.(tenantId)) ?? null;
  } catch (err) {
    console.error("[ai-agent] could not read the flag; using the current chatbot", (err as Error)?.message);
  }
  const enabled = enabledToolNames(cfg?.disabledTools);
  // F-3300: an exposure / poisoning emergency never enters the tool loop: the plain chat path answers with the fixed emergency guidance.
  if (typeof input.message === "string" && detectEmergency(input.message)) return runChat(deps, input);
  if (!cfg?.enabled || !deps.agentLlm || enabled.length === 0) return runChat(deps, input);

  const pre = await preflightChat(deps, input);
  if (pre.kind === "rejected") return pre;
  const { message, session } = pre;

  const gate = new Gate(deps, tenantId);
  if (!(await gate.open())) return dailyCapRejection(deps, tenantId, gate.refusal);

  let loop: LoopResult;
  let priorTexts: string[] = [];
  try {
    const [persona, prior] = await Promise.all([deps.store.loadPersona(tenantId), deps.store.loadHistory(tenantId, session.id)]);
    priorTexts = (prior as { content?: string }[]).map((m) => m.content ?? "");
    loop = await runAgentLoop({
      llm: deps.agentLlm,
      system: buildAgentSystemPrompt(persona, enabled, { loggedIn: identity.kind === "user" }),
      history: prior,
      message,
      // Identity comes from the server-resolved session, NEVER from the model or the request body.
      ctx: { tenantId, customerId: identity.kind === "user" ? identity.value : null, embed: deps.embed, retrieve: deps.retrieve },
      enabled,
      cost: gate,
      limits: deps.loopLimits,
    });
  } catch (err) {
    await gate.settle();
    console.error("[ai-agent] falling back to the current chatbot:", err instanceof AgentFallback ? err.reason : (err as Error)?.message);
    return runChat(deps, { ...input, skipThrottle: true });
  }
  await gate.settle();

  let answer = loop.text;
  // F-3305: the grounding check also covers agent answers. A number that appears in no tool result (and not in the farmer's own message) is never
  // shown for an amount/rate/mix question (replaced by the not-found reply) and is flagged with the caution note otherwise.
  const ungrounded = ungroundedAgainstTexts(answer, [...loop.toolOutputs, ...priorTexts], message);
  if (ungrounded.length > 0) {
    console.warn(`[ai-agent] answer states numbers not found in any tool result: ${ungrounded.length}`);
    answer = isDoseQuestion(message) ? NO_CONTEXT_REPLY : answer + UNVERIFIED_NOTE;
  }
  // F-3307: the only tool that ran was the knowledge search and it found nothing: the answer can only come from the model's memory, so give the same deterministic
  // not-found reply as the plain path instead of a confident guess.
  if (refusesEmptyKnowledge(loop.toolsUsed, loop.chunkIds, answer)) answer = NO_CONTEXT_REPLY;
  if (!isNoGroundedAnswer(answer) && needsDoseFooter(answer)) answer += DOSE_FOOTER; // F-3331
  if (loop.loginPrompted &&!/log\s?in|sign\s?in/i.test(answer)) answer += LOGIN_NOTE;
  const grounded = loop.chunkIds.length > 0 && !isNoGroundedAnswer(answer);
  const meta = { steps: loop.steps, tools: loop.toolsUsed, costMicro: toMicro(gate.totalSpent), provider: loop.provider, modelCalls: loop.modelCalls };

  async function* events(): AsyncGenerator<ChatEvent> {
    for (const piece of chunkText(answer)) yield { t: "delta", v: piece };
    const sourceChunkIds = grounded ? loop.chunkIds : [];
    let savedMessageId: string | undefined;
    try {
      const id = await deps.store.saveTurn(tenantId, session.id, message, answer, sourceChunkIds, meta);
      if (id) {
        savedMessageId = id;
        if (deps.afterTurnSaved) {
          try {
            deps.afterTurnSaved(tenantId, id);
          } catch (hookErr) {
            console.error("[ai-chat] anomaly hook threw (ignored)", hookErr);
          }
        }
      }
    } catch (err) {
      console.error("[ai-chat] failed to write chat log", err);
    }
    if (grounded && loop.sources.length) yield { t: "sources", v: loop.sources };
    const lower = answer.toLowerCase();
    let links = loop.products.filter((p) => p.name.trim().length >= 3 && lower.includes(p.name.trim().toLowerCase())).slice(0, 3);
    if (!links.length && deps.resolveProducts) links = await deps.resolveProducts(tenantId, [answer]).catch(() => []);
    if (links.length) yield { t: "products", v: links };
    yield { t: "done", ...(savedMessageId ? { messageId: savedMessageId } : {}) };
  }
  return { kind: "stream", events: events() };
}

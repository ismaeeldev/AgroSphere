import { estimateTokens } from "@/lib/ai/resilience";
import type { LlmMessage } from "./llm";
import { buildSystemPrompt, type Persona, type PromptOptions, type RetrievedChunk } from "./prompt";

// Hard prompt token budget (system + history + current message). Priority order, highest first:
//   1. system prompt with disclaimer/persona/grounding rules (never trimmed),
//   2. the current user message (<= MESSAGE_MAX_CHARS, never trimmed),
//   3. the NEWEST history turns (oldest dropped first; capped at HISTORY_SHARE of what is left),
//   4. retrieved chunks in rank order (best first), the last one trimmed to fit, the rest dropped.
// Tokens are estimated (chars/4 + 10%), deliberately on the high side.

export const PROMPT_TOKEN_BUDGET = Number(process.env.CHAT_PROMPT_TOKEN_BUDGET) || 6000;
export const HISTORY_SHARE = 0.5;
const MIN_CHUNK_TOKENS = 60; // do not bother including a sliver of a chunk

export interface FittedPrompt {
  system: string;
  history: LlmMessage[];
  chunks: RetrievedChunk[];
  tokens: number;
  droppedHistory: number;
  droppedChunks: number;
}

const msgTokens = (m: LlmMessage) => estimateTokens(m.content) + 4;

export function fitPrompt(input: {
  persona: Persona;
  chunks: RetrievedChunk[];
  prior: LlmMessage[];
  message: string;
  budget?: number;
  /** rg1: prompt variant (citations + handoff); default = current prompt. */
  promptOptions?: PromptOptions;
}): FittedPrompt {
  const budget = input.budget ?? PROMPT_TOKEN_BUDGET;
  const current: LlmMessage = { role: "user", content: input.message };
  const base = estimateTokens(buildSystemPrompt(input.persona, [], input.promptOptions)) + msgTokens(current);
  let remaining = Math.max(0, budget - base);

  // 3. newest history first, within its share.
  const historyCap = Math.floor(remaining * HISTORY_SHARE);
  const kept: LlmMessage[] = [];
  let used = 0;
  for (let i = input.prior.length - 1; i >= 0; i--) {
    const t = msgTokens(input.prior[i]);
    if (used + t > historyCap) break;
    kept.unshift(input.prior[i]);
    used += t;
  }
  // A conversation must open with a user turn (Anthropic requires it).
  while (kept.length && kept[0].role !== "user") {
    used -= msgTokens(kept[0]);
    kept.shift();
  }
  remaining -= used;

  // 4. chunks in rank order, measured against the real assembled prompt.
  const chosen: RetrievedChunk[] = [];
  const baseSystemTokens = estimateTokens(buildSystemPrompt(input.persona, [], input.promptOptions));
  const sysTokens = (cs: RetrievedChunk[]) => estimateTokens(buildSystemPrompt(input.persona, cs, input.promptOptions)) - baseSystemTokens;
  for (const c of input.chunks) {
    const trial = [...chosen, c];
    if (sysTokens(trial) <= remaining) {
      chosen.push(c);
      continue;
    }
    const room = remaining - sysTokens(chosen);
    if (room >= MIN_CHUNK_TOKENS) {
      // Shrink this chunk's content until the assembled prompt fits.
      let len = Math.min(c.content.length, Math.floor(room * 4));
      while (len > 0) {
        const cut = { ...c, content: c.content.slice(0, len) };
        if (sysTokens([...chosen, cut]) <= remaining) {
          chosen.push(cut);
          break;
        }
        len = Math.floor(len * 0.85) - 1;
      }
    }
    break; // lower-ranked chunks never jump the queue
  }

  const system = buildSystemPrompt(input.persona, chosen, input.promptOptions);
  const history = [...kept, current];
  const tokens = estimateTokens(system) + history.reduce((n, m) => n + msgTokens(m), 0);
  return {
    system,
    history,
    chunks: chosen,
    tokens,
    droppedHistory: input.prior.length - kept.length,
    droppedChunks: input.chunks.length - chosen.length,
  };
}

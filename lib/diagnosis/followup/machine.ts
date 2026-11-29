import { randomBytes } from "node:crypto";
import { FOLLOWUP_QUESTIONS, FOLLOWUP_TTL_MINUTES, isValidAnswer, planQuestions, type FollowupAnswers, type FollowupQuestionId, type FollowupQuestionView } from "./shared";

// RAG-2 - the guided diagnosis follow-up state machine, pure and server-side.
//
//   (start) asking step 0 --answer q0--> asking step 1 --answer q1--> done
//
// The row stores ONLY {state, step, answers (enum codes), nonce, expiresAt}. The client holds nothing but the current nonce:
//   - skipping a step        -> questionId must equal the question at row.step           ("wrong_step")
//   - replaying an answer    -> every accepted step rotates the nonce                    ("stale")
//   - tampering with state   -> there is no client-held state to tamper with; unknown codes are rejected ("invalid_answer")
//   - answering after finish -> "already_done"; after the TTL -> "expired"

export interface FollowupRow {
  state: "asking" | "done";
  step: number;
  answers: FollowupAnswers;
  nonce: string;
  expiresAt: Date;
}

export type Rejection = "expired" | "stale" | "wrong_step" | "invalid_answer" | "already_done";

export function newNonce(): string {
  return randomBytes(16).toString("hex");
}

export function expiryFrom(now: Date): Date {
  return new Date(now.getTime() + FOLLOWUP_TTL_MINUTES * 60_000);
}

export function isExpired(row: Pick<FollowupRow, "expiresAt">, now: Date): boolean {
  return row.expiresAt.getTime() <= now.getTime();
}

export function questionAt(categoryId: string | null | undefined, step: number): FollowupQuestionView | null {
  const id = planQuestions(categoryId)[step];
  return id ? FOLLOWUP_QUESTIONS[id] : null;
}

export type Transition = { ok: true; next: { state: "asking" | "done"; step: number; answers: FollowupAnswers; nonce: string } } | { ok: false; reason: Rejection };

export function applyAnswer(
  row: FollowupRow,
  categoryId: string | null | undefined,
  input: { questionId: unknown; answer: unknown; nonce: unknown },
  now: Date,
  makeNonce: () => string = newNonce,
): Transition {
  if (isExpired(row, now)) return { ok: false, reason: "expired" };
  if (row.state === "done") return { ok: false, reason: "already_done" };
  // Constant-shape compare is unnecessary (the nonce is a one-time capability, not a secret credential), but type is checked.
  if (typeof input.nonce !== "string" || input.nonce !== row.nonce) return { ok: false, reason: "stale" };
  const plan = planQuestions(categoryId);
  const expected = plan[row.step];
  if (!expected || input.questionId !== expected) return { ok: false, reason: "wrong_step" };
  if (!isValidAnswer(expected, input.answer)) return { ok: false, reason: "invalid_answer" };
  const answers: FollowupAnswers = { ...row.answers, [expected as FollowupQuestionId]: input.answer };
  const step = row.step + 1;
  return { ok: true, next: { state: step >= plan.length ? "done" : "asking", step, answers, nonce: makeNonce() } };
}

/** Only known question ids with valid codes survive (a stored row is data, but is re-validated before it shapes advice). */
export function sanitizeAnswers(raw: unknown): FollowupAnswers {
  const out: FollowupAnswers = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw))
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (isValidAnswer(k, v)) out[k as FollowupQuestionId] = v;
  return out;
}

import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { limit } from "@/lib/rate-limit/limit";
import type { CounterStore } from "@/lib/rate-limit/store";
import { applyAnswer, expiryFrom, isExpired, newNonce, questionAt, sanitizeAnswers, type Rejection } from "./machine";
import { buildFollowupResult } from "./refine";
import { planQuestions, type FollowupState } from "./shared";

// RAG-2 - DB side of the guided diagnosis follow-up. Everything runs inside withTenantContext (RLS) AND filters by tenantId and by
// the caller's identity (userId XOR anonymousId, from the session / signed guest cookie - never from the request body), so another
// visitor's, or another tenant's, request id is simply "not found". NO Kindwise call: the stored result is the only input.
// Available only when the tenant is on Business and switched on "Smart assistant (tools)" (the same per-tenant flag, default OFF).

export interface FollowupIdentity {
  userId: string | null;
  anonymousId: string | null;
}

export type FollowupError = {
  ok: false;
  status: number;
  error: "followup_unavailable" | "not_found" | "followup_expired" | "stale_state" | "wrong_step" | "invalid_answer" | "already_done" | "validation_error";
  message: string;
  retryable: boolean;
};
export type FollowupOutcome = { ok: true; body: FollowupState } | FollowupError;

const MSG = {
  unavailable: "This extra help is not available right now.",
  notFound: "We could not find that scan. Please scan again.",
  expired: "This follow-up has ended. Please scan again.",
  stale: "That answer is out of date. Please start again.",
  wrongStep: "Please answer the question on your screen.",
  invalid: "Please choose one of the answers.",
  done: "You already answered. Your advice is below.",
} as const;

const fail = (status: number, error: FollowupError["error"], message: string, retryable = false): FollowupError => ({ ok: false, status, error, message, retryable });

export const FOLLOWUP_RATE_LIMIT = { prefix: "ratelimit:ai-followup", limit: 30, windowSec: 600 } as const;

export async function checkFollowupRate(identityValue: string, store?: CounterStore): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const r = await limit({ ...FOLLOWUP_RATE_LIMIT, key: identityValue, onError: "memory", store, logTag: "ai-followup" });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
}

const identityWhere = (id: FollowupIdentity): Prisma.DiagnosisRequestWhereInput =>
  id.userId ? { userId: id.userId } : id.anonymousId ? { anonymousId: id.anonymousId } : { id: "__no_identity__" };

type Tx = Prisma.TransactionClient;

async function loadRequest(tx: Tx, tenantId: string, identity: FollowupIdentity, requestId: string) {
  return tx.diagnosisRequest.findFirst({
    where: { id: requestId, tenantId, ...identityWhere(identity) },
    select: {
      id: true,
      status: true,
      diseaseCategory: true,
      detectedDisease: true,
      belowConfidenceThreshold: true,
      recommendedProductIds: true,
      followup: { select: { id: true, state: true, step: true, answers: true, nonce: true, expiresAt: true } },
    },
  });
}

async function flagOn(tx: Tx, tenantId: string): Promise<boolean> {
  // F-3323: its own switch, not the smart assistant flag (a store can turn one off without losing the other).
  const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, status: true, deletedAt: true, diagnosisFollowupEnabled: true } });
  return !!t && t.plan === "business" && t.status === "active" && t.deletedAt === null && t.diagnosisFollowupEnabled === true;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadRequest>>>;
const eligible = (r: Loaded) => r.status === "complete" && !r.belowConfidenceThreshold && r.recommendedProductIds.length > 0;

async function stateOf(tx: Tx, tenantId: string, req: Loaded, row: { state: string; step: number; answers: unknown; nonce: string }): Promise<FollowupState> {
  const answers = sanitizeAnswers(row.answers);
  if (row.state === "done")
    return { state: "done", result: await buildFollowupResult(tx, tenantId, { recommendedProductIds: req.recommendedProductIds, diseaseName: req.detectedDisease }, answers) };
  const q = questionAt(req.diseaseCategory, row.step)!;
  return { state: "asking", step: row.step + 1, total: planQuestions(req.diseaseCategory).length, question: q, nonce: row.nonce };
}

/** Get-or-create the follow-up of one of the caller's own diagnoses and return the current question (or the finished advice). */
export async function startFollowup(tenantId: string, identity: FollowupIdentity, requestId: unknown, now: Date = new Date()): Promise<FollowupOutcome> {
  if (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{8,40}$/.test(requestId)) return fail(400, "validation_error", MSG.notFound);
  return withTenantContext(tenantId, async (tx): Promise<FollowupOutcome> => {
    if (!(await flagOn(tx, tenantId))) return fail(404, "followup_unavailable", MSG.unavailable);
    const req = await loadRequest(tx, tenantId, identity, requestId);
    if (!req) return fail(404, "not_found", MSG.notFound);
    if (!eligible(req)) return fail(404, "followup_unavailable", MSG.unavailable);
    let row = req.followup;
    if (!row) {
      // skipDuplicates = INSERT ... ON CONFLICT DO NOTHING: a double click racing us to the unique(diagnosisRequestId) row must not
      // abort this transaction (a caught unique violation would poison it), it just reads the winner.
      await tx.diagnosisFollowup.createMany({
        data: [{ tenantId, diagnosisRequestId: req.id, state: "asking", step: 0, answers: {}, nonce: newNonce(), expiresAt: expiryFrom(now) }],
        skipDuplicates: true,
      });
      row = (await loadRequest(tx, tenantId, identity, requestId))?.followup ?? null;
      if (!row) return fail(404, "not_found", MSG.notFound);
    }
    if (isExpired(row, now)) return fail(410, "followup_expired", MSG.expired);
    return { ok: true, body: await stateOf(tx, tenantId, req, row) };
  });
}

const REJECTION: Record<Rejection, FollowupError> = {
  expired: fail(410, "followup_expired", MSG.expired),
  stale: fail(409, "stale_state", MSG.stale),
  wrong_step: fail(409, "wrong_step", MSG.wrongStep),
  invalid_answer: fail(400, "invalid_answer", MSG.invalid),
  already_done: fail(409, "already_done", MSG.done),
};

export async function answerFollowup(
  tenantId: string,
  identity: FollowupIdentity,
  input: { requestId: unknown; questionId: unknown; answer: unknown; nonce: unknown },
  now: Date = new Date(),
): Promise<FollowupOutcome> {
  if (typeof input.requestId !== "string" || !/^[A-Za-z0-9_-]{8,40}$/.test(input.requestId)) return fail(400, "validation_error", MSG.notFound);
  const requestId = input.requestId;
  return withTenantContext(tenantId, async (tx): Promise<FollowupOutcome> => {
    if (!(await flagOn(tx, tenantId))) return fail(404, "followup_unavailable", MSG.unavailable);
    const req = await loadRequest(tx, tenantId, identity, requestId);
    if (!req || !req.followup) return fail(404, "not_found", MSG.notFound);
    if (!eligible(req)) return fail(404, "followup_unavailable", MSG.unavailable);
    const row = req.followup;
    const t = applyAnswer(
      { state: row.state === "done" ? "done" : "asking", step: row.step, answers: sanitizeAnswers(row.answers), nonce: row.nonce, expiresAt: row.expiresAt },
      req.diseaseCategory,
      input,
      now,
    );
    if (!t.ok) return REJECTION[t.reason];
    // Compare-and-set on (nonce, step, state): two concurrent submissions of the same answer cannot both advance the machine.
    const updated = await tx.diagnosisFollowup.updateMany({
      where: { id: row.id, tenantId, nonce: row.nonce, step: row.step, state: "asking" },
      data: { state: t.next.state, step: t.next.step, answers: t.next.answers as Prisma.InputJsonValue, nonce: t.next.nonce },
    });
    if (updated.count !== 1) return REJECTION.stale;
    return { ok: true, body: await stateOf(tx, tenantId, req, { state: t.next.state, step: t.next.step, answers: t.next.answers, nonce: t.next.nonce }) };
  });
}

import { withTenantContext } from "@/lib/auth-db";
import { limit } from "@/lib/rate-limit/limit";
import type { CounterStore } from "@/lib/rate-limit/store";
import type { ChatIdentity } from "./store";
import { identityWhere } from "./store";
import { FEEDBACK_REASONS, type FeedbackRating, type FeedbackReason } from "./feedback-shared";

// RAG-2 - answer feedback (thumbs). Pure helpers + the tenant-scoped store functions. One vote per (assistant message, rater);
// the rater is the SESSION identity (customer userId or guest anonymousId), never a client-supplied value, and the message must
// belong to a chat session of that same identity on that tenant (a bait message id from another visitor/tenant is "not found").

export { FEEDBACK_REASONS };
export type { FeedbackReason, FeedbackRating };

export const FEEDBACK_RATE_LIMIT = { prefix: "ratelimit:ai-feedback", limit: 20, windowSec: 60 } as const;

export type FeedbackInput = { messageId: string; rating: FeedbackRating | "clear"; reason: FeedbackReason | null };
export type FeedbackParse = { ok: true; value: FeedbackInput } | { ok: false; message: string };

export function parseFeedbackInput(raw: unknown): FeedbackParse {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "Invalid request." };
  const b = raw as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!["messageId", "rating", "reason"].includes(k)) return { ok: false, message: "Invalid request." };
  if (typeof b.messageId !== "string" || !/^[A-Za-z0-9_-]{8,40}$/.test(b.messageId)) return { ok: false, message: "Invalid request." };
  if (b.rating !== "up" && b.rating !== "down" && b.rating !== "clear") return { ok: false, message: "Choose thumbs up or down." };
  let reason: FeedbackReason | null = null;
  if (b.reason !== undefined && b.reason !== null) {
    if (b.rating !== "down" || typeof b.reason !== "string" || !FEEDBACK_REASONS.some((r) => r.value === b.reason))
      return { ok: false, message: "Choose a reason from the list." };
    reason = b.reason as FeedbackReason;
  }
  return { ok: true, value: { messageId: b.messageId, rating: b.rating, reason } };
}

export function raterKeyFor(identity: ChatIdentity): string {
  return identity.kind === "user" ? `user:${identity.value}` : `anon:${identity.value}`;
}

export async function checkFeedbackRate(identity: ChatIdentity, store?: CounterStore): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const r = await limit({ ...FEEDBACK_RATE_LIMIT, key: identity.value, onError: "memory", store, logTag: "ai-feedback" });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
}

export type SaveFeedbackResult = "saved" | "cleared" | "not_found";

export async function saveFeedback(tenantId: string, identity: ChatIdentity, input: FeedbackInput): Promise<SaveFeedbackResult> {
  const raterKey = raterKeyFor(identity);
  return withTenantContext(tenantId, async (tx) => {
    // The answer must be an ASSISTANT message of one of THIS identity's sessions on THIS tenant.
    const msg = await tx.chatMessage.findFirst({
      where: { id: input.messageId, role: "assistant", chatSession: { tenantId, ...identityWhere(identity) } },
      select: { id: true },
    });
    if (!msg) return "not_found";
    if (input.rating === "clear") {
      await tx.chatMessageFeedback.deleteMany({ where: { tenantId, chatMessageId: msg.id, raterKey } });
      return "cleared";
    }
    await tx.chatMessageFeedback.upsert({
      where: { chatMessageId_raterKey: { chatMessageId: msg.id, raterKey } },
      create: { tenantId, chatMessageId: msg.id, raterKey, rating: input.rating, reason: input.rating === "down" ? input.reason : null },
      update: { rating: input.rating, reason: input.rating === "down" ? input.reason : null },
    });
    return "saved";
  });
}

/** The visitor's own votes on the given messages (used to restore the buttons on reload). */
export async function loadOwnFeedback(tenantId: string, identity: ChatIdentity, messageIds: string[]): Promise<Record<string, FeedbackRating>> {
  if (!messageIds.length) return {};
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.chatMessageFeedback.findMany({ where: { tenantId, raterKey: raterKeyFor(identity), chatMessageId: { in: messageIds } }, select: { chatMessageId: true, rating: true } }),
  );
  const out: Record<string, FeedbackRating> = {};
  for (const r of rows) if (r.rating === "up" || r.rating === "down") out[r.chatMessageId] = r.rating;
  return out;
}

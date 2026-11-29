// Module 11 client feedback helpers (pure, unit-testable without React). Created by the client-state audit;
// the components in components/{dashboard,platform,storefront} call these so toast copy and state transitions
// live in one tested place.

export type ModerationAction = "approve" | "reject" | "acknowledge" | "dismiss" | "escalate";

export const MODERATION_REASON_MESSAGE = "Reason must be between 10 and 1000 characters.";
export const MODERATION_NETWORK_MESSAGE = "Could not reach the server. Check your connection and try again.";

const SUCCESS_TOAST: Record<ModerationAction, string> = {
  approve: "Document approved. It is now available to the tenant's chatbot.",
  reject: "Document rejected. The tenant has been emailed your reason.",
  acknowledge: "Flag acknowledged.",
  dismiss: "Flag dismissed.",
  escalate: "Tenant escalated for follow-up.",
};

export type ModerationOutcome =
  | { kind: "success"; toast: string; removeRow: true; closeDialog: true }
  | { kind: "already_resolved"; toast: string; removeRow: true; closeDialog: true }
  | { kind: "invalid_reason"; reasonError: string }
  | { kind: "failure"; message: string; toast: string };

/** Maps a /resolve response to exactly one UI outcome (inline reason error, toast, row removal, dialog close). */
export function moderationOutcome(
  res: { ok: boolean; status: number },
  body: { error?: string; message?: string; warnings?: string[] } | null,
  action: ModerationAction,
): ModerationOutcome {
  // The decision was saved but Resend failed: never claim the tenant was emailed (handler returns warnings:["rejection_email_failed"]).
  if (res.ok && action === "reject" && body?.warnings?.includes("rejection_email_failed"))
    return { kind: "success", toast: "Document rejected, but the rejection email could not be sent. Contact the tenant directly with your reason.", removeRow: true, closeDialog: true };
  if (res.ok) return { kind: "success", toast: SUCCESS_TOAST[action], removeRow: true, closeDialog: true };
  if (body?.error === "invalid_reason") return { kind: "invalid_reason", reasonError: body.message ?? MODERATION_REASON_MESSAGE };
  if (res.status === 409) {
    return { kind: "already_resolved", toast: "This item was already resolved by someone else.", removeRow: true, closeDialog: true };
  }
  const message = body?.message || "Could not complete this action.";
  return { kind: "failure", message, toast: message };
}

/** Inserts a row back into a list sorted by createdAt descending (rollback of an optimistic delete). */
export function reinsertByCreatedAtDesc<T extends { id: string; createdAt: string }>(rows: readonly T[], row: T): T[] {
  if (rows.some((r) => r.id === row.id)) return [...rows];
  const out = [...rows];
  const at = out.findIndex((r) => r.createdAt < row.createdAt);
  if (at === -1) out.push(row);
  else out.splice(at, 0, row);
  return out;
}

import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { createModerationItemTx, createModerationItem, type ContentType, type NewItem } from "./items";
import { countBusinessDays } from "@/lib/pending-application-age";
import { rejectDocument, type MailFn } from "@/lib/rag/rejection";
import { sendEmailOrThrow } from "@/lib/resend";

// Module 11.4 - the human moderation queue (SRS 2.6.2 / 2.6.2a). One ModerationItem row per flag event.
// Everything here is platform-side: callers (the /api/super-admin/moderation routes and the page) are behind
// guardSuperAdminRoute; tenant sessions never reach these functions. DB-level RLS additionally forbids a tenant
// context from updating/deleting a ModerationItem.

export const REASON_MIN = 10;
export const REASON_MAX = 1000;
/** SRS 2.6.2: target SLA of 1 business day for human review of a pending_review document. */
export const SLA_BUSINESS_DAYS = 1;

export type QueueAction = "approve" | "reject" | "acknowledge" | "dismiss";
export { createModerationItemTx, createModerationItem };
export type { ContentType, NewItem };

export interface SlaInfo {
  state: "ok" | "due_today" | "overdue";
  businessDays: number;
  label: string;
}

/**
 * SLA urgency from BUSINESS days via Module 5.2's countBusinessDays (weekends excluded): a Friday-afternoon
 * submission is still "ok" on Saturday and Sunday and only becomes due on Monday/Tuesday.
 */
export function getModerationSla(createdAt: Date, now: Date = new Date()): SlaInfo {
  const businessDays = countBusinessDays(createdAt, now);
  if (businessDays > SLA_BUSINESS_DAYS) {
    const over = businessDays - SLA_BUSINESS_DAYS;
    return { state: "overdue", businessDays, label: `Overdue by ${over} business day${over === 1 ? "" : "s"}` };
  }
  if (businessDays === SLA_BUSINESS_DAYS) return { state: "due_today", businessDays, label: "SLA due today" };
  return { state: "ok", businessDays, label: "Within SLA" };
}

export function validateReason(raw: unknown): { ok: true; reason: string } | { ok: false } {
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) return { ok: false };
  return { ok: true, reason };
}

export const INVALID_REASON_BODY = {
  error: "invalid_reason",
  message: "Reason must be between 10 and 1000 characters.",
  retryable: false,
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------

export interface QueueRow {
  id: string;
  contentType: ContentType;
  tenantId: string;
  tenantName: string;
  reason: string;
  score: number;
  status: "pending_review" | "flagged";
  createdAt: string;
  sla: SlaInfo | null; // pending_review documents only
}

const OPEN = ["pending_review", "flagged"] as const;

export async function listOpenModerationItems(now: Date = new Date(), limit = 200): Promise<QueueRow[]> {
  const rows = await withPlatformContext((tx) =>
    tx.moderationItem.findMany({
      where: { status: { in: [...OPEN] } },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: {
        id: true,
        contentType: true,
        tenantId: true,
        reason: true,
        score: true,
        status: true,
        createdAt: true,
        tenant: { select: { name: true } },
      },
    }),
  );
  return rows.map((r) => ({
    id: r.id,
    contentType: r.contentType,
    tenantId: r.tenantId,
    tenantName: r.tenant.name,
    reason: r.reason,
    score: Number(r.score),
    status: r.status as "pending_review" | "flagged",
    createdAt: r.createdAt.toISOString(),
    sla: r.contentType === "document" && r.status === "pending_review" ? getModerationSla(r.createdAt, now) : null,
  }));
}

export interface QueueDetail {
  id: string;
  contentType: ContentType;
  tenantName: string;
  status: string;
  reason: string;
  score: number;
  createdAt: string;
  title: string;
  body: string;
  transcript: Array<{ role: string; content: string; flagged: boolean }> | null;
}

export function caseStudyText(c: {
  problem: string;
  solution: string;
  result: string;
  yieldIncrease: string | null;
  crop: string;
  location: string;
  farmerName: string;
  duration: string;
  tags: string[];
  timeline: unknown;
}): string {
  const steps = Array.isArray(c.timeline)
    ? (c.timeline as Array<{ title?: unknown; description?: unknown }>).map((t) => `${String(t.title ?? "")}: ${String(t.description ?? "")}`)
    : [];
  return [
    `Crop: ${c.crop} | Location: ${c.location} | Farmer: ${c.farmerName} | Duration: ${c.duration}`,
    c.yieldIncrease ? `Headline: ${c.yieldIncrease}` : "",
    `Problem: ${c.problem}`,
    `Solution: ${c.solution}`,
    `Result: ${c.result}`,
    steps.length ? `Timeline:\n${steps.join("\n")}` : "",
    c.tags.length ? `Tags: ${c.tags.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function getModerationDetail(id: string): Promise<QueueDetail | null> {
  const item = await withPlatformContext((tx) =>
    tx.moderationItem.findUnique({ where: { id }, include: { tenant: { select: { name: true } } } }),
  );
  if (!item) return null;
  const base = {
    id: item.id,
    contentType: item.contentType as ContentType,
    tenantName: item.tenant.name,
    status: item.status,
    reason: item.reason,
    score: Number(item.score),
    createdAt: item.createdAt.toISOString(),
  };
  if (item.contentType === "document" && item.documentId) {
    const { sampleDocumentText } = await import("@/lib/rag/db");
    const doc = await withTenantContext(item.tenantId, (tx) =>
      tx.tenantDocument.findFirst({ where: { id: item.documentId!, tenantId: item.tenantId }, select: { fileName: true } }),
    );
    const text = await sampleDocumentText(item.tenantId, item.documentId, 30_000);
    return { ...base, title: doc?.fileName ?? "Document", body: text || "(No extracted text.)", transcript: null };
  }
  if (item.contentType === "chat_response" && item.chatMessageId) {
    const transcript = await withTenantContext(item.tenantId, async (tx) => {
      const msg = await tx.chatMessage.findUnique({ where: { id: item.chatMessageId! }, select: { chatSessionId: true } });
      if (!msg) return null;
      const all = await tx.chatMessage.findMany({
        where: { chatSessionId: msg.chatSessionId },
        orderBy: { createdAt: "asc" },
        take: 60,
        select: { id: true, role: true, content: true },
      });
      return all.map((m) => ({ role: m.role as string, content: m.content, flagged: m.id === item.chatMessageId }));
    });
    return {
      ...base,
      title: "Chat exchange",
      body: item.contentSnapshot ?? "",
      transcript: transcript ?? [{ role: "assistant", content: item.contentSnapshot ?? "", flagged: true }],
    };
  }
  if (item.contentType === "case_study" && item.caseStudyId) {
    const cs = await withTenantContext(item.tenantId, (tx) =>
      tx.caseStudy.findFirst({ where: { id: item.caseStudyId!, tenantId: item.tenantId } }),
    );
    return { ...base, title: "Case study", body: cs ? caseStudyText(cs) : item.contentSnapshot ?? "", transcript: null };
  }
  return { ...base, title: "Content", body: item.contentSnapshot ?? "", transcript: null };
}

// ---------------------------------------------------------------------------------------------------------------
// Resolving
// ---------------------------------------------------------------------------------------------------------------

export type ResolveOutcome =
  | { ok: true; emailed?: boolean }
  | { ok: false; code: "not_found" | "already_resolved" | "invalid_action" | "document_state_changed"; status: number };

export interface Actor {
  id: string | null;
  name: string;
}

export interface ResolveDeps {
  mail?: MailFn;
  now?: () => Date;
}

const ACTION_AUDIT = {
  approve: AUDIT_ACTIONS.MODERATION_APPROVED,
  reject: AUDIT_ACTIONS.MODERATION_REJECTED,
  acknowledge: AUDIT_ACTIONS.MODERATION_ACKNOWLEDGED,
  dismiss: AUDIT_ACTIONS.MODERATION_DISMISSED,
} as const;
const ACTION_STATUS = { approve: "approved", reject: "rejected", acknowledge: "acknowledged", dismiss: "dismissed" } as const;

/**
 * Approve/Reject apply to documents only; Acknowledge/Dismiss to chat responses and case studies (SRS 2.6.2: no
 * resubmission flow for a chat message). The atomic claim (UPDATE ... WHERE status IN open) is the FIRST statement,
 * so two reviewers acting at once can never both resolve the same row. A reject REQUIRES a validated reason.
 */
export async function resolveModerationItem(
  id: string,
  action: QueueAction,
  actor: Actor,
  reasonRaw: unknown,
  deps: ResolveDeps = {},
): Promise<ResolveOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const item = await withPlatformContext((tx) =>
    tx.moderationItem.findUnique({ where: { id }, select: { id: true, tenantId: true, contentType: true, status: true, documentId: true } }),
  );
  if (!item) return { ok: false, code: "not_found", status: 404 };
  const isDoc = item.contentType === "document";
  if ((action === "approve" || action === "reject") !== isDoc) return { ok: false, code: "invalid_action", status: 400 };

  let note: string | null = null;
  if (action === "reject") {
    const v = validateReason(reasonRaw);
    if (!v.ok) throw new InvalidReasonError();
    note = v.reason;
  }

  const priorStatus = item.status;
  const claimed = await withPlatformContext(async (tx) => {
    const res = await tx.moderationItem.updateMany({
      where: { id, status: { in: [...OPEN] } },
      data: { status: ACTION_STATUS[action], resolvedAt: now, resolvedBy: actor.id, resolutionNote: note },
    });
    if (res.count !== 1) return false;
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name,
        tenantId: null,
        action: ACTION_AUDIT[action],
        targetType: "ModerationItem",
        targetId: id,
        metadata: { tenantId: item.tenantId, contentType: item.contentType, ...(note ? { reason: note } : {}) },
      },
    });
    return true;
  });
  if (!claimed) return { ok: false, code: "already_resolved", status: 409 };

  if (!isDoc) return { ok: true };

  const revert = () =>
    withPlatformContext((tx) =>
      tx.moderationItem.updateMany({
        where: { id },
        data: { status: priorStatus, resolvedAt: null, resolvedBy: null, resolutionNote: null },
      }),
    );

  try {
    if (action === "approve") {
      const done = await approveDocument(item.tenantId, item.documentId!);
      if (!done) {
        await revert();
        return { ok: false, code: "document_state_changed", status: 409 };
      }
      return { ok: true };
    }
    const r = await rejectDocument(item.tenantId, item.documentId!, note!, deps.mail ?? sendEmailOrThrow);
    if (!r.ok) {
      await revert();
      return { ok: false, code: "document_state_changed", status: 409 };
    }
    await releaseReviewedFlagIfNoApprovedContent(item.tenantId);
    return { ok: true, emailed: r.emailed };
  } catch (err) {
    await revert().catch(() => undefined);
    throw err;
  }
}

export class InvalidReasonError extends Error {
  constructor() {
    super("invalid_reason");
    this.name = "InvalidReasonError";
  }
}

/** pending_review / flagged -> ready under the same Tenant FOR UPDATE lock the moderation decision uses. */
export async function approveDocument(tenantId: string, documentId: string): Promise<boolean> {
  return withTenantContext(tenantId, async (tx) => {
    await tx.$queryRaw`SELECT "hasReviewedAiContent" FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    const res = await tx.tenantDocument.updateMany({
      where: { id: documentId, tenantId, status: { in: ["pending_review", "flagged"] } },
      data: { status: "ready" },
    });
    if (res.count !== 1) return false;
    await tx.tenant.update({ where: { id: tenantId }, data: { hasReviewedAiContent: true } });
    return true;
  });
}

/**
 * Semantics decision (spec: pre-publish moderation applies to a tenant's FIRST content): 11.1 flips
 * hasReviewedAiContent at the first clean scan so a concurrent second upload cannot slip to `ready`. If that first
 * document is then REJECTED by a human, the tenant has no human-approved content, so the flag is released again
 * (under the same FOR UPDATE lock) as long as the tenant has no ready / pending_review document. Documents that
 * already auto-passed (ready) keep the flag set.
 */
export async function releaseReviewedFlagIfNoApprovedContent(tenantId: string): Promise<boolean> {
  return withTenantContext(tenantId, async (tx) => {
    await tx.$queryRaw`SELECT "hasReviewedAiContent" FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    const alive = await tx.tenantDocument.count({ where: { tenantId, status: { in: ["ready", "pending_review"] } } });
    if (alive > 0) return false;
    await tx.tenant.update({ where: { id: tenantId }, data: { hasReviewedAiContent: false } });
    return true;
  });
}

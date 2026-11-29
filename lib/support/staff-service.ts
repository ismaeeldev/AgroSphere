import type { Prisma } from "@prisma/client";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { computeBusinessHoursDeadline, getSlaState, SLA_HOURS, type SlaState } from "./business-hours";
import { canTransition, isStatus, type TicketStatus } from "./state-machine";
import { isAssignableStaff, staffAuthorIds } from "./authors";
import { sendBestEffort, staffReplyEmail, ticketResolvedEmail, type MailFn } from "./notify";

// Module 13.4 - Super Admin side. Platform context only (callers sit behind guardSuperAdminRoute). Audit rows carry tenantId null
// (platform-internal, classified hidden) with the ticket's tenant in metadata.
export interface StaffActor {
  id: string;
  name: string;
}
type Tx = Prisma.TransactionClient;

export interface StaffTicketRow {
  id: string;
  tenantId: string | null;
  tenantName: string | null;
  type: string;
  priority: string;
  status: string;
  subject: string;
  submittedBy: string;
  assignedTo: string | null;
  assigneeName: string | null;
  createdAt: string;
  slaBreachAt: string | null;
  sla: SlaState;
}
export interface StaffReplyDTO {
  id: string;
  fromStaff: boolean;
  /** Internal staff note: visible only in the Super Admin thread, never to the tenant. */
  internal: boolean;
  author: string;
  body: string;
  createdAt: string;
}
export interface StaffTicketDetail extends StaffTicketRow {
  body: string;
  replies: StaffReplyDTO[];
}

export interface StaffFilters {
  status?: TicketStatus;
  type?: string;
  priority?: "normal" | "priority";
  assignee?: string; // user id | "unassigned"
  breached?: boolean;
  tenantId?: string;
}
export interface StaffCursor {
  createdAt: string;
  id: string;
}

const SEL = {
  id: true, tenantId: true, type: true, priority: true, status: true, subject: true, submittedBy: true, assignedTo: true,
  createdAt: true, slaBreachAt: true, firstResponseAt: true, tenant: { select: { name: true } }, assignee: { select: { name: true, email: true } },
} as const;
type Sel = Prisma.SupportTicketGetPayload<{ select: typeof SEL }>;

function toRow(t: Sel, now: Date): StaffTicketRow {
  return {
    id: t.id, tenantId: t.tenantId, tenantName: t.tenant?.name ?? null, type: t.type, priority: t.priority, status: t.status,
    subject: t.subject, submittedBy: t.submittedBy, assignedTo: t.assignedTo, assigneeName: t.assignee ? (t.assignee.name ?? t.assignee.email) : null,
    createdAt: t.createdAt.toISOString(), slaBreachAt: t.slaBreachAt?.toISOString() ?? null,
    sla: getSlaState({ slaBreachAt: t.slaBreachAt, createdAt: t.createdAt, priority: t.priority, status: t.status, firstResponseAt: t.firstResponseAt }, now),
  };
}

export function parseStaffFilters(sp: URLSearchParams): StaffFilters {
  const f: StaffFilters = {};
  const s = sp.get("status");
  if (isStatus(s)) f.status = s;
  const type = sp.get("type");
  if (type && ["pre_sales", "platform_issue", "billing", "tenant_support"].includes(type)) f.type = type;
  const p = sp.get("priority");
  if (p === "normal" || p === "priority") f.priority = p;
  const a = sp.get("assignee");
  if (a && a.length <= 64) f.assignee = a;
  if (sp.get("breached") === "1") f.breached = true;
  const t = sp.get("tenant");
  if (t && t.length <= 64) f.tenantId = t;
  return f;
}

export async function listStaffTickets(
  filters: StaffFilters, cursor: StaffCursor | null, limit = 25, now: Date = new Date(),
): Promise<{ rows: StaffTicketRow[]; nextCursor: StaffCursor | null }> {
  const take = Math.min(Math.max(1, limit), 100);
  const and: Prisma.SupportTicketWhereInput[] = [];
  if (filters.status) and.push({ status: filters.status });
  if (filters.type) and.push({ type: filters.type as never });
  if (filters.priority) and.push({ priority: filters.priority });
  if (filters.tenantId) and.push({ tenantId: filters.tenantId });
  if (filters.assignee === "unassigned") and.push({ assignedTo: null });
  else if (filters.assignee) and.push({ assignedTo: filters.assignee });
  if (filters.breached) and.push({ slaBreachAt: { lt: now }, firstResponseAt: null, status: { notIn: ["resolved", "closed"] } });
  const cur = cursor && !Number.isNaN(Date.parse(cursor.createdAt)) ? new Date(cursor.createdAt) : null;
  if (cur && cursor) and.push({ OR: [{ createdAt: { lt: cur } }, { createdAt: cur, id: { lt: cursor.id } }] });
  const rows = await withPlatformContext((tx) =>
    tx.supportTicket.findMany({ where: { AND: and }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: take + 1, select: SEL }),
  );
  const page = rows.slice(0, take);
  const last = page[page.length - 1];
  return { rows: page.map((r) => toRow(r, now)), nextCursor: rows.length > take && last ? { createdAt: last.createdAt.toISOString(), id: last.id } : null };
}

export async function getStaffTicket(id: string, now: Date = new Date()): Promise<StaffTicketDetail | null> {
  const t = await withPlatformContext((tx) =>
    tx.supportTicket.findUnique({
      where: { id },
      select: { ...SEL, body: true, submittedByUserId: true, replies: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 500, select: { id: true, authorId: true, body: true, isInternal: true, createdAt: true } } },
    }),
  );
  if (!t) return null;
  const staff = await staffAuthorIds(t.replies.map((r) => r.authorId));
  return {
    ...toRow(t, now),
    body: t.body,
    replies: t.replies.map((r) => ({
      id: r.id, fromStaff: staff.has(r.authorId), internal: r.isInternal,
      author: r.isInternal ? "Internal note" : staff.has(r.authorId) ? "AgroSphere Support" : r.authorId === t.submittedByUserId ? t.submittedBy : "Tenant team member",
      body: r.body, createdAt: r.createdAt.toISOString(),
    })),
  };
}

const audit = (tx: Tx, a: StaffActor, action: string, id: string, tenantId: string | null, metadata: Record<string, unknown>) =>
  tx.auditLog.create({
    data: { actorUserId: a.id, actorNameSnapshot: a.name, tenantId: null, action, targetType: "SupportTicket", targetId: id, metadata: { tenantId, ...metadata } as Prisma.InputJsonValue },
  });

export type StaffTransitionOutcome = { kind: "ok"; status: TicketStatus; emailed: boolean } | { kind: "not_found" } | { kind: "illegal"; from: string } | { kind: "invalid_status" };
export async function staffTransition(actor: StaffActor, id: string, to: unknown, opts: { mail?: MailFn; now?: Date } = {}): Promise<StaffTransitionOutcome> {
  if (!isStatus(to)) return { kind: "invalid_status" };
  const now = opts.now ?? new Date();
  const r = await withPlatformContext(async (tx) => {
    const t = await tx.supportTicket.findUnique({ where: { id }, select: { status: true, priority: true, tenantId: true, subject: true, submittedBy: true } });
    if (!t) return { kind: "not_found" as const };
    if (!canTransition("staff", t.status, to)) return { kind: "illegal" as const, from: t.status };
    const data: Prisma.SupportTicketUpdateManyMutationInput =
      to === "resolved" ? { status: to, resolvedAt: now }
      : to === "reopened" ? { status: to, resolvedAt: null, slaAlertedAt: null, firstResponseAt: null, slaBreachAt: computeBusinessHoursDeadline(now, SLA_HOURS[t.priority]) }
      : { status: to };
    const res = await tx.supportTicket.updateMany({ where: { id, status: t.status }, data });
    if (res.count !== 1) return { kind: "illegal" as const, from: t.status };
    await audit(tx, actor, AUDIT_ACTIONS.SUPPORT_TICKET_STAFF_STATUS_CHANGED, id, t.tenantId, { from: t.status, to });
    return { kind: "ok" as const, t };
  });
  if (r.kind !== "ok") return r;
  const emailed = to === "resolved" ? await sendBestEffort(opts.mail, r.t.submittedBy.includes("@") ? r.t.submittedBy : null, ticketResolvedEmail({ subject: r.t.subject })) : false;
  return { kind: "ok", status: to, emailed };
}

export type AssignOutcome = { kind: "ok" } | { kind: "not_found" } | { kind: "not_staff" } | { kind: "closed" };
export async function assignTicket(actor: StaffActor, id: string, assigneeId: string | null): Promise<AssignOutcome> {
  if (assigneeId !== null && !(typeof assigneeId === "string" && (await isAssignableStaff(assigneeId)))) return { kind: "not_staff" };
  return withPlatformContext(async (tx) => {
    const t = await tx.supportTicket.findUnique({ where: { id }, select: { status: true, tenantId: true, assignedTo: true } });
    if (!t) return { kind: "not_found" as const };
    if (t.status === "closed") return { kind: "closed" as const };
    await tx.supportTicket.update({ where: { id }, data: { assignedTo: assigneeId } });
    await audit(tx, actor, AUDIT_ACTIONS.SUPPORT_TICKET_ASSIGNED, id, t.tenantId, { from: t.assignedTo, to: assigneeId });
    return { kind: "ok" as const };
  });
}

export type StaffReplyOutcome = { kind: "ok"; emailed: boolean } | { kind: "not_found" } | { kind: "closed" };
export async function addStaffReply(actor: StaffActor, id: string, body: string, opts: { mail?: MailFn } = {}): Promise<StaffReplyOutcome> {
  const r = await withPlatformContext(async (tx) => {
    // Audit C-013: row lock so a concurrent close cannot land between the status check and the reply insert.
    await tx.$queryRaw`SELECT 1 FROM "SupportTicket" WHERE "id" = ${id} FOR NO KEY UPDATE`;
    const t = await tx.supportTicket.findUnique({ where: { id }, select: { status: true, tenantId: true, subject: true, submittedBy: true } });
    if (!t) return { kind: "not_found" as const };
    if (t.status === "closed") return { kind: "closed" as const };
    await tx.ticketReply.create({ data: { ticketId: id, authorId: actor.id, body } });
    // First public staff reply: stops the SLA clock and moves a fresh (open/reopened) ticket to in_progress.
    const now = new Date();
    await tx.supportTicket.updateMany({ where: { id, firstResponseAt: null }, data: { firstResponseAt: now } });
    await tx.supportTicket.updateMany({ where: { id, status: { in: ["open", "reopened"] } }, data: { status: "in_progress" } });
    await tx.supportTicket.update({ where: { id }, data: { updatedAt: now } });
    await audit(tx, actor, AUDIT_ACTIONS.SUPPORT_TICKET_STAFF_REPLIED, id, t.tenantId, {});
    return { kind: "ok" as const, t };
  });
  if (r.kind !== "ok") return r;
  const emailed = await sendBestEffort(opts.mail, r.t.submittedBy.includes("@") ? r.t.submittedBy : null, staffReplyEmail({ subject: r.t.subject, body }));
  return { kind: "ok", emailed };
}

export type StaffNoteOutcome = { kind: "ok" } | { kind: "not_found" };
/** Internal note: stored as a TicketReply with isInternal = true. Never emailed, never returned by tenant queries, allowed on closed tickets. */
export async function addInternalNote(actor: StaffActor, id: string, body: string): Promise<StaffNoteOutcome> {
  return withPlatformContext(async (tx) => {
    const t = await tx.supportTicket.findUnique({ where: { id }, select: { tenantId: true } });
    if (!t) return { kind: "not_found" as const };
    await tx.ticketReply.create({ data: { ticketId: id, authorId: actor.id, body, isInternal: true } });
    await audit(tx, actor, AUDIT_ACTIONS.SUPPORT_TICKET_NOTE_ADDED, id, t.tenantId, {});
    return { kind: "ok" as const };
  });
}

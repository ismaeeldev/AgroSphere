import type { Prisma } from "@prisma/client";
import { likeLiteral } from "@/lib/dashboard-list-params";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { computeBusinessHoursDeadline, SLA_HOURS } from "./business-hours";
import { canTransition, isStatus, type TicketStatus } from "./state-machine";
import { priorityForPlan, TENANT_TICKETS_PER_HOUR, type TenantTicketType } from "./shared";
import { staffAuthorIds } from "./authors";
import { PLATFORM_INBOX, sendBestEffort, tenantReplyEmail, ticketCreatedEmail, type MailFn } from "./notify";

// Module 13.4 - tenant-side ticket operations. Every query runs in withTenantContext AND filters tenantId explicitly
// (defense in depth over RLS). Tenants never see assignee, SLA internals or staff identity.
export interface Actor {
  id: string;
  name: string;
  email: string | null;
}
type Tx = Prisma.TransactionClient;

export interface TenantTicketRow {
  id: string;
  type: string;
  priority: string;
  status: string;
  subject: string;
  createdAt: string;
  updatedAt: string;
}
export interface TenantReplyDTO {
  id: string;
  fromStaff: boolean;
  author: string;
  body: string;
  createdAt: string;
}
export interface TenantTicketDetail extends TenantTicketRow {
  body: string;
  replies: TenantReplyDTO[];
}

const SELECT = { id: true, type: true, priority: true, status: true, subject: true, createdAt: true, updatedAt: true } as const;
const row = (t: { id: string; type: string; priority: string; status: string; subject: string; createdAt: Date; updatedAt: Date }): TenantTicketRow => ({
  id: t.id,
  type: t.type,
  priority: t.priority,
  status: t.status,
  subject: t.subject,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

const audit = (tx: Tx, tenantId: string, a: Actor, action: string, id: string, metadata: Prisma.InputJsonValue) =>
  tx.auditLog.create({ data: { actorUserId: a.id, actorNameSnapshot: a.name, tenantId, action, targetType: "SupportTicket", targetId: id, metadata } });

export type CreateOutcome = { kind: "created"; ticket: TenantTicketRow; emailed: boolean } | { kind: "rate_limited"; retryAfterSeconds: number };

export async function createTenantTicket(
  tenantId: string,
  actor: Actor,
  input: { type: TenantTicketType; subject: string; body: string },
  opts: { now?: Date; mail?: MailFn; perHour?: number } = {},
): Promise<CreateOutcome> {
  const now = opts.now ?? new Date();
  const limit = opts.perHour ?? TENANT_TICKETS_PER_HOUR;
  const out = await withTenantContext(tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"support-create:" + tenantId}))`;
    const since = new Date(now.getTime() - 3_600_000);
    const recent = await tx.supportTicket.findMany({ where: { tenantId, createdAt: { gte: since } }, select: { createdAt: true }, orderBy: { createdAt: "asc" }, take: limit });
    if (recent.length >= limit) {
      const retry = Math.max(1, Math.ceil((recent[0].createdAt.getTime() + 3_600_000 - now.getTime()) / 1000));
      return { kind: "rate_limited" as const, retryAfterSeconds: retry };
    }
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, name: true } });
    if (!tenant) throw new Error("tenant_not_found");
    const priority = priorityForPlan(tenant.plan); // server-side only; any client field is ignored
    const t = await tx.supportTicket.create({
      data: {
        tenantId,
        type: input.type,
        priority,
        status: "open",
        submittedBy: actor.email ?? actor.name,
        submittedByUserId: actor.id,
        subject: input.subject,
        body: input.body,
        slaBreachAt: computeBusinessHoursDeadline(now, SLA_HOURS[priority]),
      },
      select: { ...SELECT, body: true },
    });
    await audit(tx, tenantId, actor, AUDIT_ACTIONS.SUPPORT_TICKET_CREATED, t.id, { type: input.type, priority });
    return { kind: "created" as const, t, tenantName: tenant.name };
  });
  if (out.kind === "rate_limited") return out;
  const mail = ticketCreatedEmail({ id: out.t.id, subject: out.t.subject, type: out.t.type, priority: out.t.priority, tenantName: out.tenantName, body: out.t.body });
  const emailed = await sendBestEffort(opts.mail, PLATFORM_INBOX(), mail);
  return { kind: "created", ticket: row(out.t), emailed };
}

export interface TenantCursor {
  createdAt: string;
  id: string;
}
export async function listTenantTickets(tenantId: string, cursor: TenantCursor | null, limit = 25): Promise<{ rows: TenantTicketRow[]; nextCursor: TenantCursor | null }> {
  const take = Math.min(Math.max(1, limit), 100);
  const cur = cursor && !Number.isNaN(Date.parse(cursor.createdAt)) ? new Date(cursor.createdAt) : null;
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.supportTicket.findMany({
      where: { tenantId, ...(cur && cursor ? { OR: [{ createdAt: { lt: cur } }, { createdAt: cur, id: { lt: cursor.id } }] } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take + 1,
      select: SELECT,
    }),
  );
  const page = rows.slice(0, take);
  const last = page[page.length - 1];
  return { rows: page.map(row), nextCursor: rows.length > take && last ? { createdAt: last.createdAt.toISOString(), id: last.id } : null };
}

export async function getTenantTicket(tenantId: string, id: string): Promise<TenantTicketDetail | null> {
  const t = await withTenantContext(tenantId, (tx) =>
    tx.supportTicket.findFirst({
      where: { id, tenantId },
      select: { ...SELECT, body: true, replies: { where: { isInternal: false }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 500, select: { id: true, authorId: true, body: true, createdAt: true } } },
    }),
  );
  if (!t) return null;
  const staff = await staffAuthorIds(t.replies.map((r) => r.authorId));
  return {
    ...row(t),
    body: t.body,
    replies: t.replies.map((r) => ({
      id: r.id,
      fromStaff: staff.has(r.authorId),
      author: staff.has(r.authorId) ? "AgroSphere Support" : "Your team",
      body: r.body,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export type ReplyOutcome = { kind: "ok"; emailed: boolean; reopened: boolean } | { kind: "not_found" } | { kind: "closed" };
export async function addTenantReply(tenantId: string, actor: Actor, id: string, body: string, opts: { mail?: MailFn } = {}): Promise<ReplyOutcome> {
  const r = await withTenantContext(tenantId, async (tx) => {
    // Audit C-013: lock the ticket row first so a concurrent staff close/reopen cannot slip between the status check and the reply insert.
    await tx.$queryRaw`SELECT 1 FROM "SupportTicket" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR NO KEY UPDATE`;
    const t = await tx.supportTicket.findFirst({
      where: { id, tenantId },
      select: { status: true, subject: true, assignedTo: true, priority: true, tenant: { select: { name: true } } },
    });
    if (!t) return { kind: "not_found" as const };
    if (t.status === "closed") return { kind: "closed" as const };
    await tx.ticketReply.create({ data: { ticketId: id, authorId: actor.id, body } });
    const reopened = t.status === "resolved";
    if (reopened) {
      await tx.supportTicket.updateMany({
        where: { id, tenantId, status: "resolved" },
        data: { status: "reopened", resolvedAt: null, slaAlertedAt: null, firstResponseAt: null, slaBreachAt: computeBusinessHoursDeadline(new Date(), SLA_HOURS[t.priority]) },
      });
    } else {
      await tx.supportTicket.updateMany({ where: { id, tenantId }, data: { updatedAt: new Date() } });
    }
    await audit(tx, tenantId, actor, AUDIT_ACTIONS.SUPPORT_TICKET_REPLIED, id, { reopened });
    return { kind: "ok" as const, reopened, subject: t.subject, assignedTo: t.assignedTo, tenantName: t.tenant?.name ?? "Tenant" };
  });
  if (r.kind !== "ok") return r;
  let to = PLATFORM_INBOX();
  if (r.assignedTo) {
    const assignee = r.assignedTo;
    const u = await withPlatformContext((tx) => tx.user.findUnique({ where: { id: assignee }, select: { email: true } }));
    if (u?.email) to = u.email;
  }
  const emailed = await sendBestEffort(opts.mail, to, tenantReplyEmail({ subject: r.subject, tenantName: r.tenantName, body }));
  return { kind: "ok", emailed, reopened: r.reopened };
}

export type TenantTransitionOutcome = { kind: "ok"; status: TicketStatus } | { kind: "not_found" } | { kind: "illegal"; from: string } | { kind: "invalid_status" };
export async function tenantTransition(tenantId: string, actor: Actor, id: string, to: unknown): Promise<TenantTransitionOutcome> {
  if (!isStatus(to)) return { kind: "invalid_status" };
  return withTenantContext(tenantId, async (tx) => {
    const t = await tx.supportTicket.findFirst({ where: { id, tenantId }, select: { status: true, priority: true } });
    if (!t) return { kind: "not_found" as const };
    if (!canTransition("tenant", t.status, to)) return { kind: "illegal" as const, from: t.status };
    const data: Prisma.SupportTicketUpdateManyMutationInput =
      to === "reopened" ? { status: to, resolvedAt: null, slaAlertedAt: null, firstResponseAt: null, slaBreachAt: computeBusinessHoursDeadline(new Date(), SLA_HOURS[t.priority]) } : { status: to };
    const res = await tx.supportTicket.updateMany({ where: { id, tenantId, status: t.status }, data });
    if (res.count !== 1) return { kind: "illegal" as const, from: t.status };
    await audit(tx, tenantId, actor, AUDIT_ACTIONS.SUPPORT_TICKET_STATUS_CHANGED, id, { from: t.status, to });
    return { kind: "ok" as const, status: to };
  });
}

export const TENANT_TICKET_STATUS_FILTERS = ["open", "in_progress", "resolved", "closed", "reopened"] as const;

/**
 * Numbered-page variant for the URL-driven list (?page=&pageSize=&q=&status=). Same tenant filter and
 * ("createdAt" DESC, id DESC) order as listTenantTickets; the page is clamped to the real page count.
 */
export async function listTenantTicketsPage(
  tenantId: string,
  p: { page: number; pageSize: number; q?: string; status?: string | null },
): Promise<{ rows: TenantTicketRow[]; page: number; pageSize: number; total: number; pageCount: number }> {
  const pageSize = Math.min(Math.max(1, Math.floor(p.pageSize)), 100);
  const status = p.status && (TENANT_TICKET_STATUS_FILTERS as readonly string[]).includes(p.status) ? (p.status as (typeof TENANT_TICKET_STATUS_FILTERS)[number]) : null;
  const q = (p.q ?? "").trim().slice(0, 100);
  const where: Prisma.SupportTicketWhereInput = { tenantId, ...(status ? { status } : {}), ...(q ? { subject: { contains: likeLiteral(q), mode: "insensitive" } } : {}) };
  return withTenantContext(tenantId, async (tx) => {
    const total = await tx.supportTicket.count({ where });
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(Math.max(1, Math.floor(p.page) || 1), pageCount);
    const rows = await tx.supportTicket.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize, select: SELECT });
    return { rows: rows.map(row), page, pageSize, total, pageCount };
  });
}

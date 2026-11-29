import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { STAFF_ROLES } from "@/lib/staff-roles";
import { actionsMatchingLabel, describeAction, labelForAction, SUBJECT_KEYS, TENANT_HIDDEN_ACTIONS } from "./action-labels";
import { FULL_DETAIL_LIMIT, INLINE_DETAIL_LIMIT, sanitizeMetadata, type DetailEntry } from "./redact";
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  encodeCursor,
  type AuditActorOption,
  type AuditCursor,
  type AuditEntryDTO,
  type AuditLogFilters,
  type AuditPageDTO,
} from "./shared";

// Module 12.7 (SRS 3.14.11) - READ-ONLY, tenant-scoped view over the existing AuditLog table.
//   * Always runs inside withTenantContext (RLS: app.tenant_id) AND carries an explicit
//     "tenantId" = $1 predicate - two independent layers. Rows with tenantId NULL (platform-context
//     entries: impersonation launch/end, platform analytics) are therefore never returned, and
//     platform-internal actions that do carry a tenantId are excluded via TENANT_HIDDEN_ACTIONS.
//   * Keyset pagination on ("createdAt" DESC, id DESC) - stable under concurrent inserts (new rows sort
//     before the cursor, so they can neither duplicate nor skip rows of later pages).
//   * No writes of any kind live in this module.

export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

interface RawRow {
  id: string;
  actorUserId: string | null;
  actorNameSnapshot: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: unknown;
  createdAt: Date;
}

const HIDDEN_SQL = Prisma.sql`CAST(${[...TENANT_HIDDEN_ACTIONS]} AS text[])`;

// Free-text search covers only what a row DISPLAYS (label, actor, entity type and the quoted subject shown by
// describeAction). It must never scan the raw metadata text: redacted keys (passwords, tokens, API keys) would
// otherwise be probeable by searching for a guessed value.
function subjectMatch(like: string): Prisma.Sql {
  const conds = SUBJECT_KEYS.map(
    (k) => Prisma.sql`(CASE WHEN jsonb_typeof(a.metadata) = 'object' THEN a.metadata ->> ${k} END) ILIKE ${like}`
  );
  return Prisma.sql`(${Prisma.join(conds, " OR ")})`;
}

export function buildWhere(tenantId: string, f: AuditLogFilters, cursor?: AuditCursor | null): Prisma.Sql {
  const parts: Prisma.Sql[] = [
    Prisma.sql`a."tenantId" = ${tenantId}`,
    Prisma.sql`NOT (a.action = ANY(${HIDDEN_SQL}))`,
  ];
  if (f.staffId) parts.push(Prisma.sql`a."actorUserId" = ${f.staffId}`);
  if (f.action) parts.push(Prisma.sql`a.action = ${f.action}`);
  if (f.targetType) parts.push(Prisma.sql`a."targetType" = ${f.targetType}`);
  if (f.targetId) parts.push(Prisma.sql`a."targetId" = ${f.targetId}`);
  if (f.dateFrom) parts.push(Prisma.sql`a."createdAt" >= ${f.dateFrom}`);
  if (f.dateTo) parts.push(Prisma.sql`a."createdAt" <= ${f.dateTo}`);
  // defence in depth for direct callers: NUL cannot be bound as Postgres text
  const search = f.search ? Array.from(f.search).filter((ch) => ch.charCodeAt(0) !== 0).join("") : undefined;
  if (search) {
    const like = `%${escapeLike(search)}%`;
    const matched = actionsMatchingLabel(search);
    parts.push(
      Prisma.sql`(a.action = ANY(CAST(${matched} AS text[])) OR a."actorNameSnapshot" ILIKE ${like} OR a."targetType" ILIKE ${like} OR ${subjectMatch(like)})`
    );
  }
  if (cursor) parts.push(Prisma.sql`(a."createdAt", a.id) < (${cursor.createdAt}, ${cursor.id})`);
  return Prisma.sql`WHERE ${Prisma.join(parts, " AND ")}`;
}

function clampLimit(limit: number | undefined): number {
  const n = Number.isFinite(limit) ? Math.floor(limit as number) : DEFAULT_PAGE_SIZE;
  return Math.min(Math.max(n, 1), MAX_PAGE_SIZE);
}

function toDTO(r: RawRow, emails: Map<string, string>): AuditEntryDTO {
  const d = sanitizeMetadata(r.metadata, INLINE_DETAIL_LIMIT);
  return {
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    actorUserId: r.actorUserId,
    actorName: r.actorNameSnapshot,
    actorEmail: r.actorUserId ? (emails.get(r.actorUserId) ?? null) : null,
    action: r.action,
    description: describeAction(r.action, r.metadata),
    targetType: r.targetType,
    targetId: r.targetId,
    details: d.entries,
    detailCount: d.totalEntries,
    detailsTruncated: d.truncated,
  };
}

/**
 * One page of the tenant's audit log, newest first. Fetches limit+1 rows to learn whether another page
 * exists, then resolves actor emails for the whole page with ONE batched User query (no N+1).
 */
export async function getTenantAuditLog(
  tenantId: string,
  filters: AuditLogFilters = {},
  opts: { limit?: number; cursor?: AuditCursor | null; page?: number | null } = {}
): Promise<AuditPageDTO> {
  if (!tenantId) throw new Error("getTenantAuditLog requires a tenantId");
  const limit = clampLimit(opts.limit);
  const where = buildWhere(tenantId, filters, opts.page ? null : opts.cursor);
  return withTenantContext(tenantId, async (tx) => {
    if (opts.page) {
      // Numbered pages: COUNT + OFFSET on the same ("createdAt" DESC, id DESC) order. An out-of-range page is clamped.
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "AuditLog" a ${where}`;
      const pageCount = Math.max(1, Math.ceil(n / limit));
      const page = Math.min(Math.max(1, Math.floor(opts.page)), pageCount);
      const pageRows = await tx.$queryRaw<RawRow[]>`
        SELECT a.id, a."actorUserId", a."actorNameSnapshot", a.action, a."targetType", a."targetId", a.metadata, a."createdAt"
        FROM "AuditLog" a
        ${where}
        ORDER BY a."createdAt" DESC, a.id DESC
        LIMIT ${limit} OFFSET ${(page - 1) * limit}`;
      const ids = [...new Set(pageRows.map((r) => r.actorUserId).filter((x): x is string => !!x))];
      const mails = new Map<string, string>();
      if (ids.length) {
        const users = await tx.user.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, email: true } });
        for (const u of users) mails.set(u.id, u.email);
      }
      return { entries: pageRows.map((r) => toDTO(r, mails)), nextCursor: null, page, pageSize: limit, total: n, pageCount };
    }
    const rows = await tx.$queryRaw<RawRow[]>`
      SELECT a.id, a."actorUserId", a."actorNameSnapshot", a.action, a."targetType", a."targetId", a.metadata, a."createdAt"
      FROM "AuditLog" a
      ${where}
      ORDER BY a."createdAt" DESC, a.id DESC
      LIMIT ${limit + 1}`;
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const actorIds = [...new Set(page.map((r) => r.actorUserId).filter((x): x is string => !!x))];
    const emails = new Map<string, string>();
    if (actorIds.length) {
      const users = await tx.user.findMany({ where: { id: { in: actorIds }, tenantId }, select: { id: true, email: true } });
      for (const u of users) emails.set(u.id, u.email);
    }
    const last = page[page.length - 1];
    return {
      entries: page.map((r) => toDTO(r, emails)),
      nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
  });
}

/** One entry with its larger (still capped, redacted) detail payload - the "View full details" fallback. */
export async function getTenantAuditEntry(
  tenantId: string,
  id: string
): Promise<(AuditEntryDTO & { details: DetailEntry[] }) | null> {
  if (!tenantId || !id) return null;
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<RawRow[]>`
      SELECT a.id, a."actorUserId", a."actorNameSnapshot", a.action, a."targetType", a."targetId", a.metadata, a."createdAt"
      FROM "AuditLog" a
      WHERE a."tenantId" = ${tenantId} AND a.id = ${id} AND NOT (a.action = ANY(${HIDDEN_SQL}))
      LIMIT 1`;
    const r = rows[0];
    if (!r) return null;
    const emails = new Map<string, string>();
    if (r.actorUserId) {
      const u = await tx.user.findFirst({ where: { id: r.actorUserId, tenantId }, select: { email: true } });
      if (u) emails.set(r.actorUserId, u.email);
    }
    const dto = toDTO(r, emails);
    const full = sanitizeMetadata(r.metadata, FULL_DETAIL_LIMIT);
    return { ...dto, details: full.entries, detailCount: full.totalEntries, detailsTruncated: full.truncated };
  });
}

/**
 * Staff filter options: the tenant's current staff plus anyone who appears in its audit history (so a
 * removed staff member stays selectable). Two queries, merged in memory.
 */
export async function getTenantAuditActors(tenantId: string): Promise<AuditActorOption[]> {
  return withTenantContext(tenantId, async (tx) => {
    const [staff, historical] = await Promise.all([
      tx.user.findMany({
        where: { tenantId, roles: { hasSome: [...STAFF_ROLES] } },
        select: { id: true, name: true, email: true },
        orderBy: { name: "asc" },
        take: 500,
      }),
      tx.$queryRaw<{ actorUserId: string; name: string }[]>`
        SELECT a."actorUserId", (ARRAY_AGG(a."actorNameSnapshot" ORDER BY a."createdAt" DESC))[1] AS name
        FROM "AuditLog" a
        WHERE a."tenantId" = ${tenantId} AND a."actorUserId" IS NOT NULL
          AND NOT (a.action = ANY(${HIDDEN_SQL}))
        GROUP BY a."actorUserId"
        LIMIT 500`,
    ]);
    const out = new Map<string, AuditActorOption>();
    for (const s of staff) out.set(s.id, { id: s.id, name: s.name || s.email, email: s.email, former: false });
    for (const h of historical) {
      if (!out.has(h.actorUserId)) out.set(h.actorUserId, { id: h.actorUserId, name: h.name, email: null, former: true });
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  });
}

export { labelForAction };

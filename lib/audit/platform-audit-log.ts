import { Prisma } from "@prisma/client";
import { platformAnalyticsDb } from "@/lib/platform-analytics-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { AUDIT_ACTION_LABELS, EXTRA_ACTION_CLASSIFICATION, describeAction, type AuditActionValue } from "./action-labels";
import { FULL_DETAIL_LIMIT, INLINE_DETAIL_LIMIT, sanitizeMetadata } from "./redact";
import { escapeLike } from "./tenant-audit-log";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, encodeCursor, type AuditCursor } from "./shared";
import type { PlatformAuditEntryDTO, PlatformAuditFilters, PlatformAuditPageDTO } from "./platform-shared";

// Module 13.5 (SRS 2.7.1) - READ-ONLY, platform_owner-only, cross-tenant view over EVERY AuditLog row (all tenants, NULL-tenant platform
// rows, impersonation rows, and the actions Module 12.7 hides from tenants). It uses the project's single sanctioned BYPASSRLS client
// (platformAnalyticsDb, the third consumer after the 5.3 order-volume aggregate and 13.2 analytics): no second role or connection.
// Only SELECTs are issued here ($queryRaw); platform_analytics_role holds SELECT only, so it cannot write AuditLog even by mistake.
// The route layer (platform-route-handlers.ts) is the owner-only gate; these functions assume an authorised caller.

const db = platformAnalyticsDb;
const IMPERSONATION = [AUDIT_ACTIONS.IMPERSONATION_LAUNCH, AUDIT_ACTIONS.IMPERSONATION_END] as string[];

const clampLimit = (n: number | undefined) =>
  Math.min(Math.max(Number.isFinite(n) ? Math.floor(n as number) : DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);

/** Registry actions whose label contains the term; unlike the tenant view this includes the tenant-hidden ones. */
export function platformActionsMatchingLabel(term: string): string[] {
  const t = term.trim().toLowerCase();
  if (!t) return [];
  return PLATFORM_FILTERABLE_ACTIONS.filter((a) => a.label.toLowerCase().includes(t)).map((a) => a.value);
}

/** Every registry action with its label - the platform view filters by ALL of them. */
// Includes the frozen-Module-8 webhook alert actions (EXTRA_ACTION_CLASSIFICATION) that are not in the AUDIT_ACTIONS registry.
export const PLATFORM_FILTERABLE_ACTIONS: { value: string; label: string }[] = [
  ...(Object.keys(AUDIT_ACTION_LABELS) as AuditActionValue[]).map((a) => ({ value: a as string, label: AUDIT_ACTION_LABELS[a] as string })),
  ...Object.entries(EXTRA_ACTION_CLASSIFICATION).map(([value, c]) => ({ value, label: c.label })),
]
  .sort((a, b) => a.label.localeCompare(b.label));

export function buildPlatformWhere(f: PlatformAuditFilters, cursor?: AuditCursor | null): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (f.actorId) parts.push(Prisma.sql`a."actorUserId" = ${f.actorId}`);
  if (f.tenantId) parts.push(Prisma.sql`a."tenantId" = ${f.tenantId}`);
  if (f.platformOnly) parts.push(Prisma.sql`a."tenantId" IS NULL`);
  if (f.action) parts.push(Prisma.sql`a.action = ${f.action}`);
  if (f.targetType) parts.push(Prisma.sql`a."targetType" = ${f.targetType}`);
  if (f.targetId) parts.push(Prisma.sql`a."targetId" = ${f.targetId}`);
  if (f.dateFrom) parts.push(Prisma.sql`a."createdAt" >= ${f.dateFrom}`);
  if (f.dateTo) parts.push(Prisma.sql`a."createdAt" <= ${f.dateTo}`);
  const search = f.search ? Array.from(f.search).filter((ch) => ch.charCodeAt(0) !== 0).join("") : undefined;
  if (search) {
    const like = `%${escapeLike(search)}%`;
    parts.push(
      Prisma.sql`(a.action = ANY(CAST(${platformActionsMatchingLabel(search)} AS text[])) OR a."actorNameSnapshot" ILIKE ${like} OR a."targetType" ILIKE ${like} OR t.name ILIKE ${like} OR t.subdomain ILIKE ${like})`
    );
  }
  if (cursor) parts.push(Prisma.sql`(a."createdAt", a.id) < (${cursor.createdAt}, ${cursor.id})`);
  return Prisma.sql`WHERE ${Prisma.join(parts, " AND ")}`;
}

interface Row {
  id: string; actorUserId: string | null; actorNameSnapshot: string; tenantId: string | null; action: string; targetType: string;
  targetId: string | null; metadata: unknown; createdAt: Date; tName: string | null; tSub: string | null; uEmail: string | null;
}

function toDTO(r: Row, limit: number): PlatformAuditEntryDTO {
  const d = sanitizeMetadata(r.metadata, limit);
  return {
    id: r.id, createdAt: r.createdAt.toISOString(), actorUserId: r.actorUserId, actorName: r.actorNameSnapshot, actorEmail: r.uEmail,
    action: r.action, description: describeAction(r.action, r.metadata), targetType: r.targetType, targetId: r.targetId,
    details: d.entries, detailCount: d.totalEntries, detailsTruncated: d.truncated,
    tenantId: r.tenantId, tenantName: r.tName, tenantSubdomain: r.tSub, tenantDeleted: !!r.tenantId && r.tName === null,
    isImpersonation: IMPERSONATION.includes(r.action),
  };
}

// Tenant name + actor email come from LEFT JOINs inside the same statement (no N+1); a hard-deleted tenant or user simply yields NULLs.
const SELECT = Prisma.sql`SELECT a.id, a."actorUserId", a."actorNameSnapshot", a."tenantId", a.action, a."targetType", a."targetId", a.metadata, a."createdAt",
  t.name AS "tName", t.subdomain AS "tSub", u.email AS "uEmail"
  FROM "AuditLog" a LEFT JOIN "Tenant" t ON t.id = a."tenantId" LEFT JOIN "User" u ON u.id = a."actorUserId"`;

export async function getPlatformAuditLog(filters: PlatformAuditFilters = {}, pagination: { cursor?: AuditCursor | null; limit?: number } = {}): Promise<PlatformAuditPageDTO> {
  const limit = clampLimit(pagination.limit);
  const where = buildPlatformWhere(filters, pagination.cursor);
  const rows = await db.$queryRaw<Row[]>(Prisma.sql`${SELECT} ${where} ORDER BY a."createdAt" DESC, a.id DESC LIMIT ${limit + 1}`);
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  return { entries: page.map((r) => toDTO(r, INLINE_DETAIL_LIMIT)), nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
}

export async function getPlatformAuditEntry(id: string): Promise<PlatformAuditEntryDTO | null> {
  if (!id) return null;
  const rows = await db.$queryRaw<Row[]>(Prisma.sql`${SELECT} WHERE a.id = ${id} LIMIT 1`);
  return rows[0] ? toDTO(rows[0], FULL_DETAIL_LIMIT) : null;
}

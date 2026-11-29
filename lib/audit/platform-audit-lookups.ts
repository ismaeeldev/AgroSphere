import { Prisma } from "@prisma/client";
import { platformAnalyticsDb } from "@/lib/platform-analytics-db";
import { escapeLike } from "./tenant-audit-log";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, encodeCursor, type AuditCursor } from "./shared";
import type { ImpersonationSessionDTO } from "./platform-shared";

// Module 13.5 - read-only lookups for the platform audit view: impersonation sessions (the ONE canonical ImpersonationSession rows,
// never copied into AuditLog-shaped rows), and the actor / tenant filter option searches. SELECT only, through the single sanctioned client.
const db = platformAnalyticsDb;
const clean = (s: string) => Array.from(s).filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127).join("").trim().slice(0, 100);

interface SessRow {
  id: string; adminUserId: string; tenantId: string; reason: string; startedAt: Date; endedAt: Date | null; expiresAt: Date;
  aName: string | null; aEmail: string | null; tName: string | null; tSub: string | null;
}

export function sessionState(r: { endedAt: Date | null; expiresAt: Date }, now = new Date()): ImpersonationSessionDTO["state"] {
  return r.endedAt ? "ended" : r.expiresAt <= now ? "expired" : "active";
}

export function toSessionDTO(r: SessRow, now = new Date()): ImpersonationSessionDTO {
  const end = r.endedAt ?? (r.expiresAt <= now ? r.expiresAt : null);
  return {
    id: r.id, adminUserId: r.adminUserId, adminName: r.aName ?? "Unknown admin", adminEmail: r.aEmail, tenantId: r.tenantId,
    tenantName: r.tName, tenantSubdomain: r.tSub, reason: r.reason, startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt ? r.endedAt.toISOString() : null, expiresAt: r.expiresAt.toISOString(),
    durationSeconds: end ? Math.max(0, Math.round((end.getTime() - r.startedAt.getTime()) / 1000)) : null, state: sessionState(r, now),
  };
}

export async function listImpersonationSessions(
  f: { actorId?: string; tenantId?: string; dateFrom?: Date; dateTo?: Date },
  p: { cursor?: AuditCursor | null; limit?: number } = {}
): Promise<{ sessions: ImpersonationSessionDTO[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(Math.floor(p.limit ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (f.actorId) parts.push(Prisma.sql`s."adminUserId" = ${f.actorId}`);
  if (f.tenantId) parts.push(Prisma.sql`s."tenantId" = ${f.tenantId}`);
  if (f.dateFrom) parts.push(Prisma.sql`s."startedAt" >= ${f.dateFrom}`);
  if (f.dateTo) parts.push(Prisma.sql`s."startedAt" <= ${f.dateTo}`);
  if (p.cursor) parts.push(Prisma.sql`(s."startedAt", s.id) < (${p.cursor.createdAt}, ${p.cursor.id})`);
  const rows = await db.$queryRaw<SessRow[]>(Prisma.sql`
    SELECT s.id, s."adminUserId", s."tenantId", s.reason, s."startedAt", s."endedAt", s."expiresAt",
      u.name AS "aName", u.email AS "aEmail", t.name AS "tName", t.subdomain AS "tSub"
    FROM "ImpersonationSession" s LEFT JOIN "User" u ON u.id = s."adminUserId" LEFT JOIN "Tenant" t ON t.id = s."tenantId"
    WHERE ${Prisma.join(parts, " AND ")} ORDER BY s."startedAt" DESC, s.id DESC LIMIT ${limit + 1}`);
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  const now = new Date();
  return { sessions: page.map((r) => toSessionDTO(r, now)), nextCursor: more && last ? encodeCursor({ createdAt: last.startedAt, id: last.id }) : null };
}

export interface PlatformActorOption { id: string; name: string; email: string; kind: "platform" | "tenant" }
export interface PlatformTenantOption { id: string; name: string; subdomain: string }

/** Platform staff always (all of them); plus any user (any tenant) whose name/email contains q. Bounded, parameterised, escaped. */
export async function searchActors(q: string): Promise<PlatformActorOption[]> {
  const term = clean(q);
  const like = `%${escapeLike(term)}%`;
  const rows = await db.$queryRaw<{ id: string; name: string; email: string; platform: boolean }[]>(Prisma.sql`
    SELECT u.id, u.name, u.email, (u."tenantId" IS NULL AND (u.roles && ARRAY['platform_owner','platform_staff']::"Role"[])) AS platform
    FROM "User" u
    WHERE (u."tenantId" IS NULL AND u.roles && ARRAY['platform_owner','platform_staff']::"Role"[])
      ${term ? Prisma.sql`OR u.name ILIKE ${like} OR u.email ILIKE ${like}` : Prisma.empty}
    ORDER BY platform DESC, u.name ASC LIMIT 50`);
  return rows.map((r) => ({ id: r.id, name: r.name, email: r.email, kind: r.platform ? "platform" : "tenant" }));
}

export async function searchTenants(q: string): Promise<PlatformTenantOption[]> {
  const term = clean(q);
  const like = `%${escapeLike(term)}%`;
  return db.$queryRaw<PlatformTenantOption[]>(Prisma.sql`
    SELECT t.id, t.name, t.subdomain FROM "Tenant" t
    ${term ? Prisma.sql`WHERE t.name ILIKE ${like} OR t.subdomain ILIKE ${like}` : Prisma.empty}
    ORDER BY t.name ASC LIMIT 20`);
}

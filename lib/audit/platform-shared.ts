import { parseAuditQuery, MAX_SEARCH_LENGTH, type AuditCursor, type AuditEntryDTO, type AuditLogFilters } from "./shared";

// Module 13.5 - pure, client-safe types + the ONE query parser for the platform (cross-tenant, owner-only) audit log.
// Reuses Module 12.7's parseAuditQuery verbatim for date/limit/cursor/search/control-char rules (UTC days, roll-over dates rejected,
// NUL refused, max page size) and only adds the cross-tenant dimensions (actor of ANY kind, tenant, platform-only scope).

export const PLATFORM_AUDIT_PATH = "/super-admin/audit";
export const PLATFORM_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export { MAX_SEARCH_LENGTH };

export interface PlatformAuditFilters extends AuditLogFilters {
  actorId?: string;
  tenantId?: string;
  /** true = only rows with no tenant (platform-level actions). */
  platformOnly?: boolean;
}

export interface PlatformAuditEntryDTO extends AuditEntryDTO {
  tenantId: string | null;
  /** null when the entry has no tenant (platform-level action). */
  tenantName: string | null;
  tenantSubdomain: string | null;
  /** tenantId set but the Tenant row no longer exists (hard-deleted after the 30-day purge). */
  tenantDeleted: boolean;
  isImpersonation: boolean;
}

export interface PlatformAuditPageDTO {
  entries: PlatformAuditEntryDTO[];
  nextCursor: string | null;
}

export interface ImpersonationSessionDTO {
  id: string;
  adminUserId: string;
  adminName: string;
  adminEmail: string | null;
  tenantId: string;
  tenantName: string | null;
  tenantSubdomain: string | null;
  reason: string; // full, never truncated
  startedAt: string;
  endedAt: string | null;
  expiresAt: string;
  durationSeconds: number | null; // null while still running
  state: "active" | "ended" | "expired";
}

export type ParsedPlatformQuery =
  | { ok: true; filters: PlatformAuditFilters; limit: number; cursor: AuditCursor | null }
  | { ok: false; message: string };

export function parsePlatformAuditQuery(sp: URLSearchParams): ParsedPlatformQuery {
  const inner = new URLSearchParams(sp);
  inner.delete("staffId"); // 12.7's tenant-staff param is not part of this API
  const base = parseAuditQuery(inner);
  if (!base.ok) return base;
  const filters: PlatformAuditFilters = { ...base.filters };
  const get = (k: string) => (sp.get(k) ?? "").trim();
  const actorId = get("actorId");
  if (actorId && actorId !== "all") {
    if (!PLATFORM_ID_RE.test(actorId)) return { ok: false, message: "Invalid actor." };
    filters.actorId = actorId;
  }
  const tenantId = get("tenantId");
  if (tenantId && tenantId !== "all") {
    if (tenantId === "platform") filters.platformOnly = true;
    else if (!PLATFORM_ID_RE.test(tenantId)) return { ok: false, message: "Invalid tenant." };
    else filters.tenantId = tenantId;
  }
  return { ok: true, filters, limit: base.limit, cursor: base.cursor };
}

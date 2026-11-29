import { zonedMidnightUtc } from "@/lib/tz";
// Module 12.7 - pure, client-safe constants/types/parsers for the tenant-visible staff audit log.

export const TENANT_AUDIT_PATH = "/dashboard/audit";
// Filter keys of the audit list URL. Lives HERE (not in the "use client" AuditLogClient): a server page importing a constant from a client
// module receives a client reference, not the array, and crashed the whole /dashboard/audit render (React #441) for every tenant.
export const AUDIT_EXTRA_KEYS = ["staffId", "action", "from", "to"] as const;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
export const MAX_SEARCH_LENGTH = 100;

export interface AuditLogFilters {
  staffId?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  dateFrom?: Date; // inclusive, UTC start of day
  dateTo?: Date; // inclusive, UTC end of day
  search?: string;
}

export interface AuditCursor {
  createdAt: Date;
  id: string;
}

export interface AuditEntryDTO {
  id: string;
  createdAt: string;
  actorUserId: string | null;
  actorName: string;
  actorEmail: string | null;
  action: string;
  description: string;
  targetType: string;
  targetId: string | null;
  details: { key: string; value: string }[];
  detailCount: number;
  detailsTruncated: boolean;
}

export interface AuditPageDTO {
  entries: AuditEntryDTO[];
  nextCursor: string | null;
  /** Present only when the caller asked for numbered pages (?page= / ?pageSize=). */
  page?: number;
  pageSize?: number;
  total?: number;
  pageCount?: number;
}

export interface AuditActorOption {
  id: string;
  name: string;
  email: string | null;
  /** true when the actor is no longer a current staff member (history only). */
  former: boolean;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ACTION_RE = /^[A-Za-z0-9_]{1,80}$/;
const TYPE_RE = /^[A-Za-z0-9_]{1,60}$/;

export function encodeCursor(c: AuditCursor): string {
  return Buffer.from(`${c.createdAt.toISOString()}|${c.id}`, "utf8").toString("base64url");
}

export function decodeCursor(raw: string): AuditCursor | null {
  if (!raw || raw.length > 200) return null;
  let text: string;
  try {
    text = Buffer.from(raw, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const i = text.indexOf("|");
  if (i < 0) return null;
  const iso = text.slice(0, i);
  const id = text.slice(i + 1);
  if (!ID_RE.test(id) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(iso)) return null;
  const createdAt = new Date(iso);
  if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== iso) return null;
  return { createdAt, id };
}

/** Audit C-011: the from/to day is the TENANT-LOCAL calendar day (platform audit keeps the default UTC). */
function parseDay(raw: string, end: boolean, tz: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const check = new Date(`${raw}T00:00:00.000Z`);
  // Reject roll-over dates (2026-02-31 -> 2026-03-03): the ISO date must round-trip.
  if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== raw) return null;
  if (tz === "UTC") return end ? new Date(`${raw}T23:59:59.999Z`) : check;
  const [y, m, d] = raw.split("-").map(Number);
  return end ? new Date(zonedMidnightUtc(y, m, d + 1, tz).getTime() - 1) : zonedMidnightUtc(y, m, d, tz);
}

export type ParsedAuditQuery =
  | { ok: true; filters: AuditLogFilters; limit: number; cursor: AuditCursor | null; page: number | null }
  | { ok: false; message: string };

/** One parser for the list route AND the server page, so they can never disagree. */
export function parseAuditQuery(sp: URLSearchParams, tz: string = "UTC"): ParsedAuditQuery {
  const get = (k: string) => (sp.get(k) ?? "").trim();
  const filters: AuditLogFilters = {};

  const staffId = get("staffId");
  if (staffId && staffId !== "all") {
    if (!ID_RE.test(staffId)) return { ok: false, message: "Invalid staff member." };
    filters.staffId = staffId;
  }
  const action = get("action");
  if (action && action !== "all") {
    if (!ACTION_RE.test(action)) return { ok: false, message: "Invalid action filter." };
    filters.action = action;
  }
  const targetType = get("targetType");
  if (targetType && targetType !== "all") {
    if (!TYPE_RE.test(targetType)) return { ok: false, message: "Invalid entity filter." };
    filters.targetType = targetType;
  }
  const targetId = get("targetId");
  if (targetId) {
    if (!ID_RE.test(targetId)) return { ok: false, message: "Invalid entity id." };
    filters.targetId = targetId;
  }
  const q = get("q");
  if (q.length > MAX_SEARCH_LENGTH) return { ok: false, message: `Search is limited to ${MAX_SEARCH_LENGTH} characters.` };
  // NUL (and other control characters) make Postgres reject the text parameter (22021 -> 500); refuse them up front.
  if (Array.from(q).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) return { ok: false, message: "Search contains invalid characters." };
  if (q) filters.search = q;

  const fromRaw = get("from");
  const toRaw = get("to");
  if (fromRaw) {
    const d = parseDay(fromRaw, false, tz);
    if (!d) return { ok: false, message: "Invalid 'from' date." };
    filters.dateFrom = d;
  }
  if (toRaw) {
    const d = parseDay(toRaw, true, tz);
    if (!d) return { ok: false, message: "Invalid 'to' date." };
    filters.dateTo = d;
  }
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
    return { ok: false, message: "The 'from' date must be on or before the 'to' date." };
  }

  let limit = DEFAULT_PAGE_SIZE;
  const limitRaw = get("limit");
  if (limitRaw) {
    if (!/^\d{1,4}$/.test(limitRaw) || Number(limitRaw) < 1) return { ok: false, message: "Invalid page size." };
    limit = Math.min(Number(limitRaw), MAX_PAGE_SIZE);
  }

  // Numbered pages (URL-driven lists): ?page= and/or ?pageSize= switch from keyset to OFFSET paging. pageSize wins over
  // the legacy `limit`, capped at MAX_PAGE_SIZE (100). Out-of-range values fall back to defaults instead of erroring.
  let page: number | null = null;
  const pageRaw = get("page");
  const pageSizeRaw = get("pageSize");
  if (pageRaw || pageSizeRaw) {
    const p = Number.parseInt(pageRaw, 10);
    page = Number.isFinite(p) && p >= 1 ? Math.min(p, 100000) : 1;
    const s = Number.parseInt(pageSizeRaw, 10);
    if (Number.isFinite(s) && s >= 1) limit = Math.min(s, MAX_PAGE_SIZE);
  }

  let cursor: AuditCursor | null = null;
  const cursorRaw = get("cursor");
  if (cursorRaw) {
    cursor = decodeCursor(cursorRaw);
    if (!cursor) return { ok: false, message: "Invalid cursor." };
  }
  return { ok: true, filters, limit, cursor: page ? null : cursor, page };
}

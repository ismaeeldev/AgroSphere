import { generateCsv, type CsvColumn } from "@/lib/csv";
import { getPlatformAuditLog } from "./platform-audit-log";
import { decodeCursor, type AuditCursor } from "./shared";
import type { PlatformAuditEntryDTO, PlatformAuditFilters } from "./platform-shared";

// Module 13.5 - CSV export of the FILTERED platform audit view. Rows come from getPlatformAuditLog (SELECT only, keyset pages of
// <= 100, details already redacted by sanitizeMetadata) so the export can never reveal more than the screen does. Cells go through
// lib/csv.ts (RFC 4180 quoting + formula-injection guard for = + - @). Bounded: at most EXPORT_ROW_CAP rows; `truncated` says so.
export const EXPORT_ROW_CAP = 10_000;
const PAGE = 100;

export const AUDIT_EXPORT_COLUMNS: CsvColumn<PlatformAuditEntryDTO>[] = [
  { header: "Timestamp (UTC)", value: (e) => e.createdAt },
  { header: "Actor", value: (e) => e.actorName },
  { header: "Actor email", value: (e) => e.actorEmail },
  { header: "Tenant", value: (e) => (e.tenantId ? (e.tenantDeleted ? "Deleted store" : e.tenantName) : "Platform") },
  { header: "Tenant subdomain", value: (e) => e.tenantSubdomain },
  { header: "Action", value: (e) => e.description },
  { header: "Action key", value: (e) => e.action },
  { header: "Target type", value: (e) => e.targetType },
  { header: "Target id", value: (e) => e.targetId },
  { header: "Details", value: (e) => e.details.map((d) => `${d.key}=${d.value}`).join("; ") },
];

export interface AuditExportResult { csv: string; rowCount: number; truncated: boolean }

export async function buildAuditExport(
  filters: PlatformAuditFilters,
  fetchPage: typeof getPlatformAuditLog = getPlatformAuditLog,
  cap: number = EXPORT_ROW_CAP
): Promise<AuditExportResult> {
  const rows: PlatformAuditEntryDTO[] = [];
  let cursor: AuditCursor | null = null;
  let truncated = false;
  for (;;) {
    const page = await fetchPage(filters, { cursor, limit: Math.min(PAGE, cap - rows.length) });
    rows.push(...page.entries);
    if (!page.nextCursor) break;
    if (rows.length >= cap) { truncated = true; break; }
    cursor = decodeCursor(page.nextCursor);
    if (!cursor) break;
  }
  return { csv: generateCsv(rows, AUDIT_EXPORT_COLUMNS), rowCount: rows.length, truncated };
}

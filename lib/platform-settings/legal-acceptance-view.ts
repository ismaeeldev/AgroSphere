import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { generateCsv, type CsvColumn } from "@/lib/csv";
import { currentLegalVersions } from "@/lib/legal-acceptance";

// Super Admin audit C - owner-only read view over the existing acceptance AuditLog rows (no new model). Each row pins
// metadata.documentVersions {terms, privacy, dpa}. No IP hash is stored at acceptance time, so none is shown.
export const LEGAL_DOCS = ["terms", "privacy", "dpa"] as const;
export type LegalDoc = (typeof LEGAL_DOCS)[number];
export const PAGE_SIZE = 50;
export const EXPORT_CAP = 10_000;

export interface AcceptanceRow { id: string; acceptedAt: string; tenantId: string; tenantName: string | null; applicant: string; versions: Record<LegalDoc, number | null> }
export interface AcceptanceFilters { doc?: LegalDoc; version?: number; page: number }

export function parseAcceptanceFilters(sp: URLSearchParams | Record<string, string | string[] | undefined>): AcceptanceFilters {
  const get = (k: string): string | undefined => {
    const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
    return Array.isArray(v) ? v[0] : (v ?? undefined);
  };
  const doc = LEGAL_DOCS.find((d) => d === get("doc"));
  const vRaw = get("version");
  const v = vRaw !== undefined && /^\d{1,6}$/.test(vRaw) ? Number(vRaw) : undefined;
  const p = get("page");
  const page = p && /^\d{1,6}$/.test(p) ? Math.max(1, Number(p)) : 1;
  return { doc, version: doc && v !== undefined ? v : undefined, page };
}

const vOf = (m: unknown): Record<LegalDoc, number | null> => {
  const dv = (m && typeof m === "object" ? (m as { documentVersions?: Record<string, unknown> }).documentVersions : null) ?? {};
  const n = (x: unknown) => (typeof x === "number" && Number.isInteger(x) ? x : null);
  return { terms: n(dv.terms), privacy: n(dv.privacy), dpa: n(dv.dpa) };
};

export async function listAcceptances(f: AcceptanceFilters, opts: { all?: boolean } = {}): Promise<{ rows: AcceptanceRow[]; total: number }> {
  const raw = await withPlatformContext((tx) =>
    tx.auditLog.findMany({ where: { action: AUDIT_ACTIONS.TENANT_TERMS_ACCEPTED }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: EXPORT_CAP, select: { id: true, createdAt: true, targetId: true, actorNameSnapshot: true, metadata: true } }),
  );
  const filtered = raw.map((r) => ({ r, v: vOf(r.metadata) })).filter((x) => !f.doc || f.version === undefined || x.v[f.doc] === f.version);
  const page = opts.all ? filtered : filtered.slice((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE);
  const ids = [...new Set(page.map((x) => x.r.targetId).filter((x): x is string => !!x))];
  const tenants = ids.length ? await prisma.tenant.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(tenants.map((t) => [t.id, t.name]));
  return {
    total: filtered.length,
    rows: page.map(({ r, v }) => ({ id: r.id, acceptedAt: r.createdAt.toISOString(), tenantId: r.targetId ?? "", tenantName: names.get(r.targetId ?? "") ?? null, applicant: r.actorNameSnapshot.replace(/^applicant:/, ""), versions: v })),
  };
}

export const ACCEPTANCE_COLUMNS: CsvColumn<AcceptanceRow>[] = [
  { header: "Accepted at (UTC)", value: (r) => r.acceptedAt },
  { header: "Tenant", value: (r) => r.tenantName ?? "Deleted store" },
  { header: "Tenant id", value: (r) => r.tenantId },
  { header: "Applicant", value: (r) => r.applicant },
  { header: "Terms version", value: (r) => r.versions.terms },
  { header: "Privacy version", value: (r) => r.versions.privacy },
  { header: "DPA version", value: (r) => r.versions.dpa },
];
export const acceptancesCsv = (rows: AcceptanceRow[]): string => generateCsv(rows, ACCEPTANCE_COLUMNS);

/** Active non-demo tenants whose newest acceptance is older than the current published version of any document, or who have no acceptance record. */
export async function tenantsBehindLatest(): Promise<{ behind: number; noRecord: number; totalActive: number; current: Record<LegalDoc, number | null> }> {
  const [current, tenants, raw] = await Promise.all([
    currentLegalVersions(),
    prisma.tenant.findMany({ where: { status: "active", isDemo: false, deletedAt: null }, select: { id: true } }),
    withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: AUDIT_ACTIONS.TENANT_TERMS_ACCEPTED }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: EXPORT_CAP, select: { targetId: true, metadata: true } })),
  ]);
  const newest = new Map<string, Record<LegalDoc, number | null>>();
  for (const r of raw) if (r.targetId && !newest.has(r.targetId)) newest.set(r.targetId, vOf(r.metadata));
  let behind = 0;
  let noRecord = 0;
  for (const t of tenants) {
    const v = newest.get(t.id);
    if (!v) { noRecord++; continue; }
    if (LEGAL_DOCS.some((d) => current[d] !== null && (v[d] ?? 0) < (current[d] as number))) behind++;
  }
  return { behind, noRecord, totalActive: tenants.length, current };
}

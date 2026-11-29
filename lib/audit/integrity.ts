import { createHmac } from "node:crypto";
import { withPlatformContext } from "@/lib/auth-db";

// SA-A-12 (SRS-matrix SA-173): AuditLog tamper EVIDENCE. See prisma/migrations/20261119100000_audit_log_anchor. Each completed UTC day is
// sealed into one HMAC-SHA256 digest over its rows (ordered by createdAt, id), chained to the previous seal's digest. The key lives in the
// server environment, never in the database, so someone with database access alone cannot recompute a valid seal after editing history.
// Pure functions below are unit-tested; the DB wrappers are thin.
export interface AuditRowForSeal {
  id: string;
  createdAt: Date;
  actorUserId: string | null;
  tenantId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  actorNameSnapshot: string;
  metadata: unknown;
}

export function chainSecret(env: Record<string, string | undefined> = process.env): string {
  const s = env.AUDIT_CHAIN_SECRET ?? env.AUTH_SECRET ?? env.NEXTAUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUDIT_CHAIN_SECRET / AUTH_SECRET is not set; refusing to seal or verify the audit chain.");
  return s;
}

/** Key-sorted JSON so a jsonb round trip can never change the digest. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
}

export function rowLine(r: AuditRowForSeal): string {
  // Closing pass F: actorNameSnapshot and metadata are DELIBERATELY not sealed. They may hold personal data that GDPR erasure must be able to
  // pseudonymise (lib/audit/pseudonymize.ts); the seal proves existence, order, actor id, tenant, action and target of every row.
  return [r.id, r.createdAt.toISOString(), r.actorUserId ?? "", r.tenantId ?? "", r.action, r.targetType, r.targetId ?? ""].join("|");
}

export function computeDayDigest(rows: AuditRowForSeal[], prevDigest: string | null, secret: string): string {
  const h = createHmac("sha256", secret);
  h.update(`prev:${prevDigest ?? ""}\ncount:${rows.length}\n`);
  for (const r of rows) h.update(rowLine(r) + "\n");
  return h.digest("hex");
}

const dayStart = (day: string) => new Date(`${day}T00:00:00.000Z`);
const dayEnd = (day: string) => new Date(dayStart(day).getTime() + 86_400_000);
export const utcDay = (d: Date) => d.toISOString().slice(0, 10);

export interface Anchor { day: string; rowCount: number; digest: string; prevDigest: string | null }
export interface IntegrityStore {
  rowsForDay(day: string): Promise<AuditRowForSeal[]>;
  anchors(): Promise<Anchor[]>; // ascending by day
  insertAnchor(a: Anchor): Promise<void>;
  /** Distinct UTC days (ascending) that have rows, from `fromDay` (inclusive) up to but excluding `beforeDay`. */
  daysWithRows(fromDay: string, beforeDay: string): Promise<string[]>;
}

export const dbIntegrityStore: IntegrityStore = {
  async rowsForDay(day) {
    return withPlatformContext((tx) =>
      tx.auditLog.findMany({
        where: { createdAt: { gte: dayStart(day), lt: dayEnd(day) } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, createdAt: true, actorUserId: true, tenantId: true, action: true, targetType: true, targetId: true, actorNameSnapshot: true, metadata: true },
      })
    );
  },
  async anchors() {
    return withPlatformContext((tx) => tx.auditLogAnchor.findMany({ orderBy: { day: "asc" }, select: { day: true, rowCount: true, digest: true, prevDigest: true } }));
  },
  async insertAnchor(a) {
    await withPlatformContext((tx) => tx.auditLogAnchor.create({ data: a }));
  },
  async daysWithRows(fromDay, beforeDay) {
    const rows = await withPlatformContext((tx) =>
      tx.$queryRaw<{ d: string }[]>`SELECT DISTINCT to_char("createdAt", 'YYYY-MM-DD') AS d FROM "AuditLog" WHERE "createdAt" >= ${dayStart(fromDay)} AND "createdAt" < ${dayStart(beforeDay)} ORDER BY d`
    );
    return rows.map((r) => r.d);
  },
};

/** Seals every completed (before today, UTC) day with rows that has no anchor yet. Returns the days sealed. */
export async function sealPendingDays(store: IntegrityStore = dbIntegrityStore, now = new Date(), secret = chainSecret()): Promise<string[]> {
  const today = utcDay(now);
  const anchors = await store.anchors();
  const sealedSet = new Set(anchors.map((a) => a.day));
  let prev = anchors.length ? anchors[anchors.length - 1] : null;
  // Only days AFTER the newest seal are sealed: sealing an older gap day later would chain out of order.
  const from = prev ? utcDay(new Date(dayStart(prev.day).getTime() + 86_400_000)) : "2000-01-01";
  const days = (await store.daysWithRows(from, today)).filter((d) => !sealedSet.has(d));
  const done: string[] = [];
  for (const day of days) {
    const rows = await store.rowsForDay(day);
    if (!rows.length) continue;
    const anchor: Anchor = { day, rowCount: rows.length, digest: computeDayDigest(rows, prev?.digest ?? null, secret), prevDigest: prev?.digest ?? null };
    await store.insertAnchor(anchor);
    prev = anchor;
    done.push(day);
  }
  return done;
}

export interface IntegrityBreak { day: string; kind: "digest_mismatch" | "row_count_mismatch" | "chain_link_broken" | "anchor_missing_middle" }

/**
 * Recomputes every sealed day on or after `sinceDay` (default: the 7-year retention horizon; older rows are legitimately swept) and checks
 * the prevDigest links. Returns the breaks (empty = intact).
 */
export async function verifyChain(store: IntegrityStore = dbIntegrityStore, secret = chainSecret(), now = new Date()): Promise<IntegrityBreak[]> {
  const horizon = utcDay(new Date(now.getTime() - (7 * 365 + 3) * 86_400_000));
  const anchors = await store.anchors();
  const breaks: IntegrityBreak[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    if (i > 0 && a.prevDigest !== anchors[i - 1].digest) breaks.push({ day: a.day, kind: "chain_link_broken" });
    if (a.day < horizon) continue;
    const rows = await store.rowsForDay(a.day);
    if (rows.length !== a.rowCount) {
      breaks.push({ day: a.day, kind: "row_count_mismatch" });
      continue;
    }
    if (computeDayDigest(rows, a.prevDigest, secret) !== a.digest) breaks.push({ day: a.day, kind: "digest_mismatch" });
  }
  return breaks;
}

import type { Prisma } from "@prisma/client";
import { zonedMidnightUtc } from "@/lib/tz";

// Module 11.3 - pure Diagnosis Log filter parsing / where-building (no framework imports; unit-testable).
// ---- Diagnosis Log filters (pure; composed with AND) ---------------------------------------------------

export type ConfidenceFilter = "all" | "above" | "below";
export type OutcomeFilter = "all" | "led_to_order" | "no_order";

export interface LogFilters {
  disease: string | null;
  from: Date | null;
  /** exclusive upper bound (the day AFTER the chosen `to` date) */
  toExclusive: Date | null;
  confidence: ConfidenceFilter;
  outcome: OutcomeFilter;
  page: number;
  pageSize: number;
  /** Whitelisted sort key (?sort=createdAt|disease) and direction (?dir=asc|desc); newest first by default. */
  sort: "createdAt" | "disease";
  dir: "asc" | "desc";
}

/** Audit C-011: returns the tenant-local midnight (UTC instant) that STARTS the chosen day; default tz UTC keeps the old behaviour. */
function parseDay(v: string | null, tz: string, addDays = 0): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00.000Z`);
  // Round-trip check: V8 silently rolls "2026-02-31" over to March 3rd.
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  const [y, m, day] = v.split("-").map(Number);
  return zonedMidnightUtc(y, m, day + addDays, tz);
}

export function parseLogFilters(sp: URLSearchParams, tz: string = "UTC"): LogFilters {
  const disease = sp.get("disease")?.trim().slice(0, 200) || null;
  const from = parseDay(sp.get("from"), tz);
  const toExclusive = parseDay(sp.get("to"), tz, 1);
  const conf = sp.get("confidence");
  const out = sp.get("outcome");
  // Capped: an absurd page (1e21, Infinity) would overflow the DB offset and 500 instead of returning an empty page.
  const page = Math.min(100_000, Math.max(1, Math.floor(Number(sp.get("page"))) || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(sp.get("pageSize"))) || 25));
  return {
    disease,
    from,
    toExclusive,
    confidence: conf === "above" || conf === "below" ? conf : "all",
    outcome: out === "led_to_order" || out === "no_order" ? out : "all",
    page,
    pageSize,
    sort: sp.get("sort") === "disease" ? "disease" : "createdAt",
    dir: sp.get("dir") === "asc" ? "asc" : "desc",
  };
}

export function buildLogWhere(tenantId: string, f: LogFilters): Prisma.DiagnosisRequestWhereInput {
  const and: Prisma.DiagnosisRequestWhereInput[] = [];
  if (f.disease) and.push({ detectedDisease: f.disease });
  if (f.from || f.toExclusive) and.push({ createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.toExclusive ? { lt: f.toExclusive } : {}) } });
  // "Confidence level" is the binary decision boundary the platform actually uses.
  if (f.confidence === "below") and.push({ belowConfidenceThreshold: true });
  if (f.confidence === "above") and.push({ belowConfidenceThreshold: false, status: "complete" });
  // Outcome = resultingOrderId IS NOT NULL (a concrete column condition, never inferred at read time).
  if (f.outcome === "led_to_order") and.push({ resultingOrderId: { not: null } });
  if (f.outcome === "no_order") and.push({ resultingOrderId: null });
  return { tenantId, ...(and.length ? { AND: and } : {}) };
}


import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD } from "./config";

// Module 11.3 - Dashboard side: /dashboard/ai/diagnosis (settings), /diagnosis-log, /diagnosis-rules and their
// /api/dashboard/ai/* routes. Gate: guardDashboardRoute(["tenant_owner","tenant_admin"], tenantId, "business").
// Deliberately NO enable/disable toggle and NO threshold setting anywhere (plan tier is the only gate; the
// confidence floor is a platform constant).

export const DIAGNOSIS_ROLES: Role[] = ["tenant_owner", "tenant_admin"];
export const DIAGNOSIS_SETTINGS_PATH = "/dashboard/ai/diagnosis";
export const DIAGNOSIS_LOG_PATH = "/dashboard/ai/diagnosis-log";
export const DIAGNOSIS_RULES_PATH = "/dashboard/ai/diagnosis-rules";

export async function guardDiagnosisRoute(
  req: NextRequest,
  path: string,
): Promise<{ ok: true; tenantId: string; actor: { id: string; name: string } } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(DIAGNOSIS_ROLES, req.headers.get("x-tenant-id") ?? "", "business", undefined, req.method, path);
    const u = ctx.session!.user as { id: string; name?: string | null; email?: string | null };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: u.id, name: u.name ?? u.email ?? "staff" } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function diagnosisApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}

export { buildLogWhere, parseLogFilters } from "./log-filters";
export type { ConfidenceFilter, LogFilters, OutcomeFilter } from "./log-filters";

export interface DiagnosisLogRowDTO {
  id: string;
  createdAt: string;
  /** Short-lived SIGNED delivery URL minted after the staff guard + tenant-scoped read; null if unavailable. */
  thumbnailUrl: string | null;
  disease: string | null;
  status: "processing" | "complete" | "failed";
  /** Staff-only evidentiary view: the raw confidence percent (storefront never gets it below the floor). */
  confidencePercent: number | null;
  belowThreshold: boolean;
  products: { id: string; name: string }[];
  ledToOrder: boolean;
  resultingOrderId: string | null;
}

export const DIAGNOSIS_THRESHOLD_PERCENT = Math.round(PLATFORM_DIAGNOSIS_CONFIDENCE_THRESHOLD * 100);

export async function loadDiagnosisStats(tenantId: string, days = 30): Promise<{ total: number; below: number; ordered: number }> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return withTenantContext(tenantId, async (tx) => {
    // Synthetic health-check rows are excluded from EVERY count (the ordered query and the Analytics funnel already did; total/below did not, so the tiles disagreed with the funnel).
    const where = { tenantId, isSyntheticCheck: false, createdAt: { gte: since } };
    const [total, below, ordered] = await Promise.all([
      tx.diagnosisRequest.count({ where }),
      tx.diagnosisRequest.count({ where: { ...where, belowConfidenceThreshold: true } }),
      // 16.1 sweep: only orders that were actually paid count as "ordered" (same rule as getDiagnosisFunnel).
      tx.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "DiagnosisRequest" d JOIN "Order" o ON o.id = d."resultingOrderId" AND o."tenantId" = d."tenantId"
        WHERE d."tenantId" = ${tenantId} AND d."isSyntheticCheck" = false AND d."createdAt" >= ${since}
        AND NOT (o.status::text IN ('pending','payment_failed') OR (o.status::text = 'cancelled' AND o."stockDecrementedAt" IS NULL))`.then((r) => r[0]?.n ?? 0),
    ]);
    return { total, below, ordered };
  });
}

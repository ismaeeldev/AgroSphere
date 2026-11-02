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
): Promise<{ ok: true; tenantId: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(DIAGNOSIS_ROLES, req.headers.get("x-tenant-id") ?? "", "business", undefined, req.method, path);
    return { ok: true, tenantId: ctx.resolvedTenantId! };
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
    const where = { tenantId, createdAt: { gte: since } };
    const [total, below, ordered] = await Promise.all([
      tx.diagnosisRequest.count({ where }),
      tx.diagnosisRequest.count({ where: { ...where, belowConfidenceThreshold: true } }),
      tx.diagnosisRequest.count({ where: { ...where, resultingOrderId: { not: null } } }),
    ]);
    return { total, below, ordered };
  });
}

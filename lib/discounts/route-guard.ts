import { NextRequest, NextResponse } from "next/server";
import { Prisma, type Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { computeDiscountStatus, type DiscountScopeValue, type DiscountTypeValue, type DiscountStatus } from "./shared";

// Module 6.6 — /dashboard/discounts and /api/dashboard/discounts/* guard. SRS 3.1.1: Discounts &
// Coupons belong to order_manager (+ tenant_owner/tenant_admin); finance_manager, product_manager
// and content_manager are rejected server-side. Plan gate: Standard minimum (Module 3.3's
// PLAN_GATED_ROUTES "/dashboard/discounts" row) — passed as guardDashboardRoute's minimumPlan,
// i.e. a HARD block (GuardError "plan_required" -> 403 plan_upgrade_required for API routes; the
// page renders the locked-preview EmptyState instead).
export const DISCOUNT_ROLES: Role[] = ["order_manager", "tenant_owner", "tenant_admin"];
export const DISCOUNTS_PATH = "/dashboard/discounts";

export async function guardDiscountsRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string; actor: { id: string; nameSnapshot: string } } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(
      DISCOUNT_ROLES,
      req.headers.get("x-tenant-id") ?? "",
      "standard",
      undefined,
      req.method,
      DISCOUNTS_PATH
    );
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, nameSnapshot: actorNameSnapshotOf(user) } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function discountApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}

/** True when a Prisma error is the case-insensitive code uniqueness index firing. */
export function isDuplicateCodeError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return true;
    // Raw-SQL / functional-index violations can surface as P2010 carrying the Postgres 23505 code.
    if (err.code === "P2010" && /23505|discount_tenant_code_lower_idx/.test(JSON.stringify(err.meta ?? {}) + err.message)) return true;
  }
  return !!err && typeof err === "object" && /discount_tenant_code_lower_idx/.test(String((err as { message?: unknown }).message ?? ""));
}

export interface DiscountRowDTO {
  id: string;
  code: string;
  type: DiscountTypeValue;
  value: number;
  usageLimitGlobal: number | null;
  usageLimitPerCustomer: number | null;
  minimumOrderValue: number | null;
  scope: DiscountScopeValue;
  scopeIds: string[];
  startDate: string | null;
  expiryDate: string | null;
  isActive: boolean;
  redemptionsUsed: number;
  status: DiscountStatus;
  createdAt: string;
}

type DiscountRecord = {
  id: string;
  code: string;
  type: DiscountTypeValue;
  value: Prisma.Decimal;
  usageLimitGlobal: number | null;
  usageLimitPerCustomer: number | null;
  minimumOrderValue: Prisma.Decimal | null;
  scope: DiscountScopeValue;
  scopeIds: string[];
  startDate: Date | null;
  expiryDate: Date | null;
  isActive: boolean;
  redemptionsUsed: number;
  createdAt: Date;
};

export function toDiscountDTO(d: DiscountRecord, now: Date = new Date()): DiscountRowDTO {
  return {
    id: d.id,
    code: d.code,
    type: d.type,
    value: Number(d.value),
    usageLimitGlobal: d.usageLimitGlobal,
    usageLimitPerCustomer: d.usageLimitPerCustomer,
    minimumOrderValue: d.minimumOrderValue === null ? null : Number(d.minimumOrderValue),
    scope: d.scope,
    scopeIds: d.scopeIds,
    startDate: d.startDate?.toISOString() ?? null,
    expiryDate: d.expiryDate?.toISOString() ?? null,
    isActive: d.isActive,
    redemptionsUsed: d.redemptionsUsed,
    status: computeDiscountStatus(d, now),
    createdAt: d.createdAt.toISOString(),
  };
}

/**
 * Case-insensitive duplicate check using the SAME lower() expression as the unique index (a
 * courtesy pre-check for a clean 409; the index is the real guarantee, caught as a fallback).
 */
export async function findDuplicateCode(
  tx: Prisma.TransactionClient,
  tenantId: string,
  code: string,
  excludeId: string | null
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Discount"
    WHERE "tenantId" = ${tenantId} AND lower(code) = lower(${code})
      AND (${excludeId}::text IS NULL OR id <> ${excludeId}::text)
    LIMIT 1
  `;
  return rows.length > 0;
}

/** Scope ids must belong to THIS tenant (RLS already hides others; this also rejects typos/stale ids). */
export async function scopeIdsAreValid(
  tx: Prisma.TransactionClient,
  tenantId: string,
  scope: DiscountScopeValue,
  scopeIds: string[]
): Promise<boolean> {
  if (scope === "store_wide") return true;
  if (scope === "products") {
    const count = await tx.product.count({ where: { tenantId, id: { in: scopeIds } } });
    return count === scopeIds.length;
  }
  const count = await tx.category.count({ where: { tenantId, id: { in: scopeIds } } });
  return count === scopeIds.length;
}

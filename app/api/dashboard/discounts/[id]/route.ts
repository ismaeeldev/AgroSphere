import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { parseDiscountInput } from "@/lib/discounts/shared";
import {
  guardDiscountsRoute,
  discountApiError,
  findDuplicateCode,
  isDuplicateCodeError,
  scopeIdsAreValid,
  toDiscountDTO,
} from "@/lib/discounts/route-guard";

// PATCH — two shapes:
//   { isActive: boolean }  (ONLY that key) -> the kill-switch toggle (Deactivate / Reactivate)
//   full form payload                      -> edit, validated exactly like create
// Never touches redemptionsUsed: the counter is written solely by redeemDiscountCode.
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardDiscountsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const isToggleOnly =
    body && typeof body === "object" && Object.keys(body).length === 1 && typeof (body as { isActive?: unknown }).isActive === "boolean";

  if (isToggleOnly) {
    const isActive = (body as { isActive: boolean }).isActive;
    const updated = await withTenantContext(tenantId, async (tx) => {
      const res = await tx.discount.updateMany({ where: { id, tenantId }, data: { isActive } });
      if (res.count !== 1) return null;
      return tx.discount.findUnique({ where: { id } });
    });
    if (!updated) return discountApiError(404, "not_found", "Discount not found.");
    return NextResponse.json({ discount: toDiscountDTO(updated) });
  }

  const parsed = parseDiscountInput(body);
  if (!parsed.ok) return discountApiError(400, "validation_error", parsed.message, { field: parsed.field });
  const input = parsed.data;

  try {
    const result = await withTenantContext(tenantId, async (tx) => {
      const existing = await tx.discount.findFirst({ where: { id, tenantId }, select: { id: true } });
      if (!existing) return { kind: "not_found" as const };
      // Excludes this discount itself, so re-saving its own code (or only changing its casing)
      // never self-collides.
      if (await findDuplicateCode(tx, tenantId, input.code, id)) return { kind: "duplicate" as const };
      if (!(await scopeIdsAreValid(tx, tenantId, input.scope, input.scopeIds))) return { kind: "bad_scope" as const };
      // An edit payload that omits isActive leaves the kill switch as-is (parseDiscountInput's
      // create-time default of `true` must never silently reactivate a deactivated code).
      const { isActive, ...rest } = input;
      const keepActiveFlag = !(body && typeof body === "object" && "isActive" in body);
      const discount = await tx.discount.update({ where: { id }, data: keepActiveFlag ? rest : { ...rest, isActive } });
      return { kind: "updated" as const, discount };
    });
    if (result.kind === "not_found") return discountApiError(404, "not_found", "Discount not found.");
    if (result.kind === "duplicate") {
      return discountApiError(409, "duplicate_discount_code", `A discount with the code "${input.code}" already exists.`, { field: "code" });
    }
    if (result.kind === "bad_scope") {
      return discountApiError(400, "validation_error", "Some selected items no longer exist — reselect and try again.", { field: "scopeIds" });
    }
    return NextResponse.json({ discount: toDiscountDTO(result.discount) });
  } catch (err) {
    if (isDuplicateCodeError(err)) {
      return discountApiError(409, "duplicate_discount_code", `A discount with the code "${input.code}" already exists.`, { field: "code" });
    }
    throw err;
  }
}

// DELETE — hard delete ONLY for a code that has never been redeemed. A redeemed code's
// DiscountRedemption rows are the permanent per-customer usage record (SRS 3.5.4: redemptions are
// never returned), so deleting it — and letting the tenant recreate the same code with a fresh
// counter — would reopen exactly the redemption-cycling hole the permanence rule closes. Those must
// be deactivated instead (the FK is also ON DELETE RESTRICT as a DB backstop).
async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardDiscountsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.discount.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) return "not_found" as const;
    const redemptions = await tx.discountRedemption.count({ where: { discountId: id } });
    if (redemptions > 0) return "in_use" as const;
    await tx.discount.delete({ where: { id } });
    return "deleted" as const;
  });

  if (result === "not_found") return discountApiError(404, "not_found", "Discount not found.");
  if (result === "in_use") {
    return discountApiError(
      409,
      "discount_has_redemptions",
      "This code has already been used, so it can't be deleted — deactivate it instead to stop further use."
    );
  }
  return NextResponse.json({ success: true });
}

export const PATCH = withCsrfCheck(tenantSubdomainFromRequest, patchHandler);
export const DELETE = withCsrfCheck(tenantSubdomainFromRequest, deleteHandler);

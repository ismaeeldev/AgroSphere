import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { parseDiscountInput } from "@/lib/discounts/shared";
import { wholeAmountCurrencyError } from "@/lib/product-validation";
import {
  guardDiscountsRoute,
  discountApiError,
  findDuplicateCode,
  isDuplicateCodeError,
  scopeIdsAreValid,
  toDiscountDTO,
} from "@/lib/discounts/route-guard";
import { Prisma } from "@prisma/client";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// PATCH — two shapes:
//   { isActive: boolean }  (ONLY that key) -> the kill-switch toggle (Deactivate / Reactivate)
//   full form payload                      -> edit, validated exactly like create
// Never touches redemptionsUsed: the counter is written solely by redeemDiscountCode.
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardDiscountsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const audit = (tx: Prisma.TransactionClient, action: string, metadata: Prisma.InputJsonValue) =>
    tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId, action, targetType: "Discount", targetId: id, metadata },
    });

  const body = await req.json().catch(() => null);
  const isToggleOnly =
    body && typeof body === "object" && Object.keys(body).length === 1 && typeof (body as { isActive?: unknown }).isActive === "boolean";

  if (isToggleOnly) {
    const isActive = (body as { isActive: boolean }).isActive;
    const updated = await withTenantContext(tenantId, async (tx) => {
      const res = await tx.discount.updateMany({ where: { id, tenantId }, data: { isActive } });
      if (res.count !== 1) return null;
      await audit(tx, isActive ? AUDIT_ACTIONS.DISCOUNT_UPDATED : AUDIT_ACTIONS.DISCOUNT_DEACTIVATED, { isActive });
      return tx.discount.findUnique({ where: { id } });
    });
    if (!updated) return discountApiError(404, "not_found", "Discount not found.");
    return NextResponse.json({ discount: toDiscountDTO(updated) });
  }

  const parsed = parseDiscountInput(body, { isEdit: true });
  if (!parsed.ok) return discountApiError(400, "validation_error", parsed.message, { field: parsed.field });
  const input = parsed.data;
  // F-2102: a fixed-amount discount in a zero-decimal store currency must be a whole number.
  if (input.type === "fixed") {
    const cur = await withTenantContext(tenantId, (tx) => tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultCurrency: true } }));
    const curErr = wholeAmountCurrencyError(input.value, cur?.defaultCurrency ?? "USD", "Fixed discount");
    if (curErr) return discountApiError(400, "validation_error", curErr, { field: "value" });
  }

  try {
    const result = await withTenantContext(tenantId, async (tx) => {
      const existing = await tx.discount.findFirst({ where: { id, tenantId }, select: { id: true, redemptionsUsed: true } });
      if (!existing) return { kind: "not_found" as const };
      if (input.usageLimitGlobal !== null && input.usageLimitGlobal !== undefined && input.usageLimitGlobal < existing.redemptionsUsed) {
        return { kind: "limit_below_used" as const, used: existing.redemptionsUsed };
      }
      // Excludes this discount itself, so re-saving its own code (or only changing its casing)
      // never self-collides.
      if (await findDuplicateCode(tx, tenantId, input.code, id)) return { kind: "duplicate" as const };
      if (!(await scopeIdsAreValid(tx, tenantId, input.scope, input.scopeIds))) return { kind: "bad_scope" as const };
      // An edit payload that omits isActive leaves the kill switch as-is (parseDiscountInput's
      // create-time default of `true` must never silently reactivate a deactivated code).
      const { isActive, usageLimitPerCustomer, ...rest0 } = input;
      // An omitted usageLimitPerCustomer on edit leaves the stored value untouched.
      const rest = body && typeof body === "object" && "usageLimitPerCustomer" in body ? { ...rest0, usageLimitPerCustomer } : rest0;
      const keepActiveFlag = !(body && typeof body === "object" && "isActive" in body);
      const discount = await tx.discount.update({ where: { id }, data: keepActiveFlag ? rest : { ...rest, isActive } });
      await audit(tx, !keepActiveFlag && !isActive ? AUDIT_ACTIONS.DISCOUNT_DEACTIVATED : AUDIT_ACTIONS.DISCOUNT_UPDATED, { code: discount.code, changed: Object.keys(rest) });
      return { kind: "updated" as const, discount };
    });
    if (result.kind === "not_found") return discountApiError(404, "not_found", "Discount not found.");
    if (result.kind === "limit_below_used") {
      return discountApiError(400, "validation_error", `The global usage limit cannot be lower than the ${result.used} redemption(s) already used.`, { field: "usageLimitGlobal" });
    }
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
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  let result: "not_found" | "in_use" | "deleted";
  try {
  result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.discount.findFirst({ where: { id, tenantId }, select: { id: true, code: true } });
    if (!existing) return "not_found" as const;
    const redemptions = await tx.discountRedemption.count({ where: { discountId: id } });
    if (redemptions > 0) return "in_use" as const;
    await tx.discount.delete({ where: { id } });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.nameSnapshot,
        tenantId,
        action: AUDIT_ACTIONS.DISCOUNT_DELETED,
        targetType: "Discount",
        targetId: id,
        metadata: { code: existing.code },
      },
    });
    return "deleted" as const;
  });
  } catch (err) {
    // FK backstop (ON DELETE RESTRICT): a redemption/order landed between the count and the delete.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") result = "in_use";
    else throw err;
  }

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

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));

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

// GET — the /dashboard/discounts DataTable, plus the scope-picker options (the tenant's categories
// and non-archived products). The options are served HERE rather than via the categories/products
// APIs because those are product_manager-scoped and order_manager (who owns Discounts per SRS
// 3.1.1) must not be granted them just to fill a picker.
export async function GET(req: NextRequest) {
  const guard = await guardDiscountsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;

  const data = await withTenantContext(tenantId, async (tx) => {
    // Sequential, not Promise.all — one interactive transaction is one connection.
    const discounts = await tx.discount.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } });
    const categories = await tx.category.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const products = await tx.product.findMany({
      where: { tenantId, archivedAt: null },
      select: { id: true, name: true, categoryId: true },
      orderBy: { name: "asc" },
    });
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultCurrency: true } });
    return { discounts, categories, products, currency: tenant?.defaultCurrency ?? "USD" };
  });

  const now = new Date();
  return NextResponse.json({
    discounts: data.discounts.map((d) => toDiscountDTO(d, now)),
    scopeOptions: { categories: data.categories, products: data.products },
    currency: data.currency,
  });
}

// POST — create. Server-side validation is authoritative (percentage <= 100, code auto-uppercased,
// case-insensitive uniqueness), independent of the Dialog's own client-side checks.
async function postHandler(req: NextRequest) {
  const guard = await guardDiscountsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;

  const body = await req.json().catch(() => null);
  const parsed = parseDiscountInput(body);
  if (!parsed.ok) return discountApiError(400, "validation_error", parsed.message, { field: parsed.field });
  const input = parsed.data;

  try {
    const result = await withTenantContext(tenantId, async (tx) => {
      if (await findDuplicateCode(tx, tenantId, input.code, null)) return { kind: "duplicate" as const };
      if (!(await scopeIdsAreValid(tx, tenantId, input.scope, input.scopeIds))) return { kind: "bad_scope" as const };
      const discount = await tx.discount.create({ data: { tenantId, ...input } });
      return { kind: "created" as const, discount };
    });
    if (result.kind === "duplicate") {
      return discountApiError(409, "duplicate_discount_code", `A discount with the code "${input.code}" already exists.`, { field: "code" });
    }
    if (result.kind === "bad_scope") {
      return discountApiError(400, "validation_error", "Some selected items no longer exist — reselect and try again.", { field: "scopeIds" });
    }
    return NextResponse.json({ discount: toDiscountDTO(result.discount) }, { status: 201 });
  } catch (err) {
    // DB-level backstop: two concurrent creates of the same code (any casing) racing past the
    // pre-check above both hit discount_tenant_code_lower_idx; the loser lands here.
    if (isDuplicateCodeError(err)) {
      return discountApiError(409, "duplicate_discount_code", `A discount with the code "${input.code}" already exists.`, { field: "code" });
    }
    throw err;
  }
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, postHandler);

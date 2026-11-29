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
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";
import { parseListParams, sliceForPage, likeLiteral } from "@/lib/dashboard-list-params";

const DISCOUNT_SORTS = ["code", "redemptionsUsed", "status", "createdAt"] as const;
const DISCOUNT_STATUSES = ["active", "scheduled", "expired", "exhausted", "deactivated"] as const;

// GET — the /dashboard/discounts DataTable, plus the scope-picker options (the tenant's categories
// and non-archived products). The options are served HERE rather than via the categories/products
// APIs because those are product_manager-scoped and order_manager (who owns Discounts per SRS
// 3.1.1) must not be granted them just to fill a picker.
async function GETImpl(req: NextRequest) {
  const guard = await guardDiscountsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;

  // Optional URL-driven pagination (?page=&pageSize=<=100&q=&sort=code|redemptionsUsed|status|createdAt&dir=&status=).
  // `status` is the COMPUTED status (active/scheduled/expired/exhausted/deactivated), so filtering and sorting run over the
  // capped (1000) tenant set in memory and the page is sliced. Scope-picker options are returned only with ?options=1
  // (first load / after a save), so paging does not re-read up to 5000 products. Without page/pageSize: legacy response.
  const sp = req.nextUrl.searchParams;
  const lp = parseListParams(sp, { defaultSort: "createdAt", defaultDir: "desc", sorts: DISCOUNT_SORTS, statuses: DISCOUNT_STATUSES });
  if (lp.paginated) {
    const withOptions = sp.get("options") === "1";
    const data = await withTenantContext(tenantId, async (tx) => {
      const discounts = await tx.discount.findMany({
        where: { tenantId, ...(lp.q ? { code: { contains: likeLiteral(lp.q), mode: "insensitive" as const } } : {}) },
        orderBy: { createdAt: "desc" },
        take: 1000,
      });
      const categories = withOptions ? await tx.category.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 1000 }) : [];
      const products = withOptions
        ? await tx.product.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, name: true, categoryId: true }, orderBy: { name: "asc" }, take: 5000 })
        : [];
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultCurrency: true } });
      return { discounts, categories, products, currency: tenant?.defaultCurrency ?? "USD" };
    });
    const now = new Date();
    const dtos = data.discounts.map((d) => toDiscountDTO(d, now)).filter((d) => !lp.status || d.status === lp.status);
    const key = lp.sort ?? "createdAt";
    const sign = lp.dir === "asc" ? 1 : -1;
    dtos.sort((a, b) => {
      const av = a[key as "code" | "redemptionsUsed" | "status" | "createdAt"];
      const bv = b[key as "code" | "redemptionsUsed" | "status" | "createdAt"];
      const c = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return c * sign || a.id.localeCompare(b.id);
    });
    const { rows, meta } = sliceForPage(dtos, lp.page, lp.pageSize);
    return NextResponse.json({
      discounts: rows,
      ...(withOptions ? { scopeOptions: { categories: data.categories, products: data.products } } : {}),
      currency: data.currency,
      page: meta.page,
      pageSize: meta.pageSize,
      total: meta.total,
      pageCount: meta.pageCount,
    });
  }

  const data = await withTenantContext(tenantId, async (tx) => {
    // Sequential, not Promise.all — one interactive transaction is one connection.
    const discounts = await tx.discount.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 1000 });
    const categories = await tx.category.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 1000 });
    const products = await tx.product.findMany({
      where: { tenantId, archivedAt: null },
      select: { id: true, name: true, categoryId: true },
      orderBy: { name: "asc" },
      take: 5000,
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
  const { tenantId, actor } = guard;

  const body = await req.json().catch(() => null);
  const parsed = parseDiscountInput(body);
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
      if (await findDuplicateCode(tx, tenantId, input.code, null)) return { kind: "duplicate" as const };
      if (!(await scopeIdsAreValid(tx, tenantId, input.scope, input.scopeIds))) return { kind: "bad_scope" as const };
      const discount = await tx.discount.create({ data: { tenantId, ...input } });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          actorNameSnapshot: actor.nameSnapshot,
          tenantId,
          action: AUDIT_ACTIONS.DISCOUNT_CREATED,
          targetType: "Discount",
          targetId: discount.id,
          metadata: { code: discount.code, type: discount.type, scope: discount.scope },
        },
      });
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

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

export const GET = withErrorHandling(GETImpl);

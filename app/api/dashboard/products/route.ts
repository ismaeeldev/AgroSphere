import { packSizeError } from "@/lib/pack-unit-price";
import { NextRequest, NextResponse } from "next/server";
import { tenantSubdomainFromRequest, withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { foreignAssetError, productBaseSchema, productValidationBody, validateRegulatoryGate, priceCurrencyError, registrationRequiredError } from "@/lib/product-validation";
import { createProductInTx } from "@/lib/product-create";
import { REGULATORY_PENDING_CODE, REGULATORY_PENDING_MESSAGE } from "@/lib/regulatory-review";
import { withErrorHandling } from "@/lib/with-error-handling";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { auditProductEvents } from "@/lib/audit/product-audit";

import type { Prisma } from "@prisma/client";
import { matchesStockFilter } from "@/lib/low-stock";
import { pageMeta, parseListParams, sliceForPage, type PageMeta, likeLiteral } from "@/lib/dashboard-list-params";
import { withStorefrontChromeRefresh } from "@/lib/storefront/chrome-data";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;
/** Sort whitelist for the paginated list (?sort=). */
const PRODUCT_SORTS = ["name", "price", "stock"] as const;

// GET — list products for /dashboard/products' DataTable, including the tenant's
// defaultLowStockThreshold (so the client can compute the low-stock inline flag per SRS 3.3.1b:
// `stock <= (lowStockThreshold ?? tenant.defaultLowStockThreshold)`).
async function GETImpl(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      [...ALLOWED_ROLES],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/products"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;

  // Optional URL-driven pagination (?page=&pageSize=&q=&sort=&dir=&status=&category=&stock=&regulatory=). Without
  // page/pageSize the legacy full-list response below is returned unchanged.
  const sp = req.nextUrl.searchParams;
  const lp = parseListParams(sp, { defaultSort: "name", defaultDir: "asc", sorts: PRODUCT_SORTS, statuses: ["active", "inactive", "archived"] });
  if (lp.paginated) {
    const category = sp.get("category");
    const stockRaw = sp.get("stock");
    const regRaw = sp.get("regulatory");
    const stock = stockRaw === "in_stock" || stockRaw === "low_stock" || stockRaw === "out_of_stock" ? stockRaw : null;
    const where: Prisma.ProductWhereInput = {
      tenantId,
      ...(category && category !== "all" ? { categoryId: category.slice(0, 64) } : {}),
      ...(regRaw === "general_use" || regRaw === "restricted_use" ? { regulatoryClass: regRaw } : {}),
      ...(lp.q ? { name: { contains: likeLiteral(lp.q), mode: "insensitive" as const } } : {}),
      ...(lp.status === "archived" ? { archivedAt: { not: null } } : {}),
      ...(lp.status === "active" ? { archivedAt: null, isActive: true } : {}),
      ...(lp.status === "inactive" ? { archivedAt: null, isActive: false } : {}),
    };
    const sortKey = (lp.sort ?? "name") as "name" | "price" | "stock";
    const orderBy: Prisma.ProductOrderByWithRelationInput[] = [{ [sortKey]: lp.dir }, { id: "asc" }];
    // Round-trip budget: every independent read runs in its OWN tenant context on its own pooled connection, concurrently, so the request
    // waits for the slowest single read (BEGIN+context, then the statement) instead of six statements queued on one connection. The page rows
    // are fetched speculatively for the requested page in the same wave and only re-fetched when the page had to be clamped. Each read is still
    // RLS-scoped (withTenantContext) and READ COMMITTED, exactly the isolation the single transaction gave.
    const catP = withTenantContext(tenantId, (tx) => tx.category.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 1000 }));
    const dosP = withTenantContext(tenantId, (tx) => tx.productDosageConfig.findMany({ where: { tenantId }, select: { productId: true }, take: 5000 }));
    // One statement for the four status counts AND the tenant default threshold.
    const tallyP = withTenantContext(tenantId, (tx) =>
      tx.$queryRaw<{ cAll: number; cActive: number; cInactive: number; cArchived: number; defaultLow: number | null }[]>`
          SELECT COUNT(*)::int AS "cAll",
                 (COUNT(*) FILTER (WHERE "archivedAt" IS NULL AND "isActive" = true))::int AS "cActive",
                 (COUNT(*) FILTER (WHERE "archivedAt" IS NULL AND "isActive" = false))::int AS "cInactive",
                 (COUNT(*) FILTER (WHERE "archivedAt" IS NOT NULL))::int AS "cArchived",
                 (SELECT t."defaultLowStockThreshold" FROM "Tenant" t WHERE t."id" = ${tenantId})::int AS "defaultLow"
          FROM "Product" WHERE "tenantId" = ${tenantId}`,
    );
    // Stock value of the live (active, not archived) catalog per currency, in cents (price x 100 x stock) so the client adds integers only.
    const valueP = withTenantContext(tenantId, (tx) =>
      tx.$queryRaw<{ currency: string; cents: string; products: number }[]>`
          SELECT "currency", (SUM(ROUND("price" * 100)::numeric * "stock"))::text AS "cents", COUNT(*)::int AS "products"
          FROM "Product" WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL AND "isActive" = true GROUP BY "currency"`,
    );
    const allP = stock ? withTenantContext(tenantId, (tx) => tx.product.findMany({ where, orderBy, take: 5000 })) : null;
    const countP = stock ? null : withTenantContext(tenantId, (tx) => tx.product.count({ where }));
    const specP = stock ? null : withTenantContext(tenantId, (tx) => tx.product.findMany({ where, orderBy, skip: (lp.page - 1) * lp.pageSize, take: lp.pageSize }));
    const [categories, dosageRows, tally, allRows, countRaw, specRows, stockValue] = await Promise.all([catP, dosP, tallyP, allP, countP, specP, valueP]);
    const paged = await (async () => {
      const { cAll = 0, cActive = 0, cInactive = 0, cArchived = 0, defaultLow: tenantLow = null } = tally[0] ?? {};
      const defaultLow = tenantLow ?? 5;
      let rows: NonNullable<typeof specRows>;
      let total: number;
      let meta: PageMeta;
      if (stock) {
        // The stock predicate compares each product's own threshold to its stock, so it is applied to the capped
        // (5000) matching set and then sliced. Same predicate as the list, export and the low-stock banner.
        const all = allRows ?? [];
        const matches = all.filter((p) => matchesStockFilter(p, stock, defaultLow));
        const sliced = sliceForPage(matches, lp.page, lp.pageSize);
        rows = sliced.rows;
        meta = sliced.meta;
        total = matches.length;
      } else {
        total = Math.min(countRaw ?? 0, 5000);
        meta = pageMeta(total, lp.page, lp.pageSize);
        rows = meta.page === lp.page ? (specRows ?? []) : await withTenantContext(tenantId, (tx) => tx.product.findMany({ where, orderBy, skip: (meta.page - 1) * lp.pageSize, take: lp.pageSize }));
      }
      const configured = new Set(dosageRows.map((d) => d.productId));
      return {
        rows: rows.map((p) => ({ ...p, hasDosageConfig: configured.has(p.id) })),
        categories,
        defaultLow,
        meta,
        total,
        counts: { all: cAll, active: cActive, inactive: cInactive, archived: cArchived },
        stockValue,
      };
    })();
    return NextResponse.json({
      products: paged.rows.map((p) => ({ ...p, price: Number(p.price), rating: p.rating === null ? null : Number(p.rating) })),
      categories: paged.categories,
      defaultLowStockThreshold: paged.defaultLow,
      page: paged.meta.page,
      pageSize: paged.meta.pageSize,
      total: paged.total,
      pageCount: paged.meta.pageCount,
      counts: paged.counts,
      stockValue: paged.stockValue,
    });
  }

  const result = await withTenantContext(tenantId, async (tx) => {
    const [products, categories, tenant, dosageRows] = await Promise.all([
      // Product has no createdAt/updatedAt column in this schema — ordering by name is the
      // stable, deterministic choice available.
      tx.product.findMany({ where: { tenantId }, orderBy: { name: "asc" }, take: 5000 }),
      tx.category.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 1000 }),
      tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultLowStockThreshold: true } }),
      // Module 9.3: which products already have dosage config (drives the "No dosage config" badge).
      tx.productDosageConfig.findMany({ where: { tenantId }, select: { productId: true }, take: 5000 }),
    ]);
    const configured = new Set(dosageRows.map((d) => d.productId));
    return {
      products: products.map((p) => ({ ...p, hasDosageConfig: configured.has(p.id) })),
      categories,
      defaultLowStockThreshold: tenant?.defaultLowStockThreshold ?? 5,
    };
  });

  // Decimal/BigInt fields aren't directly JSON-serializable — normalize to plain numbers.
  const products = result.products.map((p) => ({
    ...p,
    price: Number(p.price),
    rating: p.rating === null ? null : Number(p.rating),
  }));

  return NextResponse.json({
    products,
    categories: result.categories,
    defaultLowStockThreshold: result.defaultLowStockThreshold,
  });
}

async function postHandler(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      [...ALLOWED_ROLES],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/products"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;

  const body = await req.json().catch(() => null);
  const parsed = productBaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(productValidationBody(parsed.error), { status: 400 });
  }
  const input = parsed.data;

  const regErr = registrationRequiredError(input);
  if (regErr) return NextResponse.json({ error: "validation_error", message: regErr, retryable: false, fields: { registrationNumber: regErr }, fieldErrors: { registrationNumber: [regErr] } }, { status: 400 });
  const packErr = packSizeError(input);
  if (packErr) return NextResponse.json({ error: "validation_error", message: packErr, retryable: false, fields: { packSize: packErr }, fieldErrors: { packSize: [packErr] } }, { status: 400 });
  const priceErr = priceCurrencyError(input);
  if (priceErr) return NextResponse.json({ error: "validation_error", message: priceErr, retryable: false, fields: { price: priceErr }, fieldErrors: { price: [priceErr] } }, { status: 400 });
  const gateError = validateRegulatoryGate(input);
  if (gateError) {
    return NextResponse.json({ error: "regulatory_gate", message: gateError, retryable: false, fields: { approvedLabelUrl: gateError } }, { status: 400 });
  }

  const assetErr = foreignAssetError(tenantId, [...input.images, input.approvedLabelUrl]);
  if (assetErr) {
    return NextResponse.json({ error: "validation_error", message: assetErr, retryable: false, fields: { images: assetErr } }, { status: 400 });
  }

  try {
    // Module 12.1: the create body lives in lib/product-create.ts so bulk CSV import shares it.
    const product = await withTenantContext(tenantId, async (tx) => {
      const created = await createProductInTx(tx, tenantId, input);
      // Module 16.3 (SRS 3.14.11): tenant-visible audit row in the same transaction as the create.
      await auditProductEvents(tx, tenantId, guardCtx.session!.user as { id: string; name?: string | null; email?: string | null }, AUDIT_ACTIONS.PRODUCT_CREATED, [{ id: created.id, name: created.name }]);
      return created;
    });
    return NextResponse.json({ product: { ...product, price: Number(product.price) } }, { status: 201 });
  } catch (err) {
    if (err instanceof Error && (err as { code?: string }).code === REGULATORY_PENDING_CODE) {
      return NextResponse.json({ error: "regulatory_review_pending", message: (err as Error).message || REGULATORY_PENDING_MESSAGE, retryable: false }, { status: 409 });
    }
    if (err instanceof Error && (err as { code?: string }).code === "INVALID_CATEGORY") {
      return NextResponse.json(
        { error: "invalid_category", message: "Selected category does not belong to this tenant.", retryable: false },
        { status: 400 }
      );
    }
    if (err instanceof Error && (err as { code?: string }).code === "DUPLICATE_SKU") {
      return NextResponse.json(
        { error: "duplicate_sku", message: `A product with SKU "${input.sku}" already exists.`, retryable: false },
        { status: 409 }
      );
    }
    // Real DB-level backstop: the partial unique index (product_tenant_sku_idx) can still reject
    // a race the app-level SELECT-then-INSERT check above missed.
    if (err && typeof err === "object" && "code" in err && (err as { code?: string }).code === "P2002") {
      return NextResponse.json(
        { error: "duplicate_sku", message: `A product with SKU "${input.sku}" already exists.`, retryable: false },
        { status: 409 }
      );
    }
    throw err;
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, withStorefrontChromeRefresh(postHandler)));

export const GET = withErrorHandling(GETImpl);

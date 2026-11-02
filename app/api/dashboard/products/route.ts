import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { productBaseSchema, validateRegulatoryGate } from "@/lib/product-validation";
import { createProductInTx } from "@/lib/product-create";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

// GET — list products for /dashboard/products' DataTable, including the tenant's
// defaultLowStockThreshold (so the client can compute the low-stock inline flag per SRS 3.3.1b:
// `stock <= (lowStockThreshold ?? tenant.defaultLowStockThreshold)`).
export async function GET(req: NextRequest) {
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

  const result = await withTenantContext(tenantId, async (tx) => {
    const [products, categories, tenant, dosageRows] = await Promise.all([
      // Product has no createdAt/updatedAt column in this schema — ordering by name is the
      // stable, deterministic choice available.
      tx.product.findMany({ where: { tenantId }, orderBy: { name: "asc" } }),
      tx.category.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultLowStockThreshold: true } }),
      // Module 9.3: which products already have dosage config (drives the "No dosage config" badge).
      tx.productDosageConfig.findMany({ where: { tenantId }, select: { productId: true } }),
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
    return NextResponse.json(
      {
        error: "validation_error",
        message: parsed.error.issues[0]?.message ?? "Invalid product data.",
        retryable: false,
      },
      { status: 400 }
    );
  }
  const input = parsed.data;

  const gateError = validateRegulatoryGate(input);
  if (gateError) {
    return NextResponse.json({ error: "regulatory_gate", message: gateError, retryable: false }, { status: 400 });
  }

  try {
    // Module 12.1: the create body lives in lib/product-create.ts so bulk CSV import shares it.
    const product = await withTenantContext(tenantId, (tx) => createProductInTx(tx, tenantId, input));
    return NextResponse.json({ product: { ...product, price: Number(product.price) } }, { status: 201 });
  } catch (err) {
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

export const POST = withCsrfCheck(null, postHandler);

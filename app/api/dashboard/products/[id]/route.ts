import { flagBundlesForArchivedProducts, isProductInAnyBundle } from "@/lib/bundles/server";
import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { productBaseSchema, validateRegulatoryGate } from "@/lib/product-validation";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

async function getHandler(req: NextRequest, ...args: unknown[]) {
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
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const result = await withTenantContext(tenantId, async (tx) => {
    const product = await tx.product.findFirst({ where: { id, tenantId } });
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultLowStockThreshold: true } });
    return { product, defaultLowStockThreshold: tenant?.defaultLowStockThreshold ?? 5 };
  });

  if (!result.product) {
    return NextResponse.json({ error: "not_found", message: "Product not found.", retryable: false }, { status: 404 });
  }
  return NextResponse.json({
    product: { ...result.product, price: Number(result.product.price), rating: result.product.rating === null ? null : Number(result.product.rating) },
    defaultLowStockThreshold: result.defaultLowStockThreshold,
  });
}

async function patchHandler(req: NextRequest, ...args: unknown[]) {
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
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const parsed = productBaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation_error", message: parsed.error.issues[0]?.message ?? "Invalid product data.", retryable: false },
      { status: 400 }
    );
  }
  const input = parsed.data;

  const gateError = validateRegulatoryGate(input);
  if (gateError) {
    return NextResponse.json({ error: "regulatory_gate", message: gateError, retryable: false }, { status: 400 });
  }

  try {
    const product = await withTenantContext(tenantId, async (tx) => {
      const existing = await tx.product.findFirst({ where: { id, tenantId }, select: { id: true } });
      if (!existing) {
        throw Object.assign(new Error("not_found"), { code: "NOT_FOUND" });
      }
      const category = await tx.category.findFirst({ where: { id: input.categoryId, tenantId }, select: { id: true } });
      if (!category) {
        throw Object.assign(new Error("invalid_category"), { code: "INVALID_CATEGORY" });
      }
      if (input.sku) {
        const existingSku = await tx.product.findFirst({
          where: { tenantId, sku: input.sku, id: { not: id } },
          select: { id: true },
        });
        if (existingSku) {
          throw Object.assign(new Error("duplicate_sku"), { code: "DUPLICATE_SKU" });
        }
      }
      // Deliberately does NOT touch archivedAt/stock/stockVersion here — those are owned by the
      // DELETE/restock routes respectively, never the general edit form.
      return tx.product.update({
        where: { id },
        data: {
          name: input.name,
          description: input.description,
          categoryId: input.categoryId,
          price: input.price,
          currency: input.currency,
          images: input.images,
          lowStockThreshold: input.lowStockThreshold ?? null,
          sku: input.sku ?? null,
          roleTag: input.roleTag ?? null,
          regulatoryClass: input.regulatoryClass,
          approvedLabelUrl: input.approvedLabelUrl ?? null,
          requiresApplicatorCredential: input.requiresApplicatorCredential,
          isActive: input.isActive,
        },
      });
    });
    return NextResponse.json({ product: { ...product, price: Number(product.price) } });
  } catch (err) {
    if (err instanceof Error && (err as { code?: string }).code === "NOT_FOUND") {
      return NextResponse.json({ error: "not_found", message: "Product not found.", retryable: false }, { status: 404 });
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
    if (err && typeof err === "object" && "code" in err && (err as { code?: string }).code === "P2002") {
      return NextResponse.json(
        { error: "duplicate_sku", message: `A product with SKU "${input.sku}" already exists.`, retryable: false },
        { status: 409 }
      );
    }
    throw err;
  }
}

// DELETE — archive-or-hard-delete, per SRS 3.3.1: a product with ANY OrderItem referencing it is
// NEVER hard-deleted (archivedAt = now() instead); zero-order-history products are hard-deleted
// freely. The COUNT and the actual delete/archive happen inside ONE withTenantContext transaction
// (same atomicity reasoning as the Category delete route), so a concurrent order placement can't
// race between the count-check and the delete. No force-override path exists — this is a hard
// rule, never admin-overridable, per the spec.
async function deleteHandler(req: NextRequest, ...args: unknown[]) {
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
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.product.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) return { kind: "not_found" as const };

    const orderItemCount = await tx.orderItem.count({ where: { productId: id } });
    // Module 12.3: a bundle constituent (BundleItem FK is RESTRICT) is archived, never hard-deleted.
    const inBundle = await isProductInAnyBundle(tx, tenantId, id);
    if (orderItemCount > 0 || inBundle) {
      await tx.product.update({ where: { id }, data: { archivedAt: new Date() } });
      // Module 12.3: same transaction - FLAG referencing active bundles (needsAttention), never deactivate.
      await flagBundlesForArchivedProducts(tx, tenantId, [id]);
      // Module 9.3 deletion-sync: the dosage config has no value once its product is archived, and
      // is removed in this SAME transaction (never a separate follow-up call).
      await tx.productDosageConfig.deleteMany({ where: { productId: id, tenantId } });
      return { kind: "archived" as const };
    }
    // Hard delete: ProductDosageConfig.productId is ON DELETE CASCADE, removed by the database.
    await tx.product.delete({ where: { id } });
    return { kind: "deleted" as const };
  });

  if (result.kind === "not_found") {
    return NextResponse.json({ error: "not_found", message: "Product not found.", retryable: false }, { status: 404 });
  }
  if (result.kind === "archived") {
    return NextResponse.json({
      archived: true,
      message: "Product archived — it has order history and cannot be permanently deleted.",
    });
  }
  return NextResponse.json({ archived: false, message: "Product deleted." });
}

export const GET = getHandler;
export const PATCH = withCsrfCheck(null, patchHandler);
export const DELETE = withCsrfCheck(null, deleteHandler);

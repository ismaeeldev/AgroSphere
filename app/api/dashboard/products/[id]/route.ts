import { expiryAlertStageFor } from "@/lib/products/expiry-alerts";
import { removeIdFromDiscountScopes } from "@/lib/discounts/scope-cleanup";
import { flagBundlesForArchivedProducts, flagOverpricedBundles, isProductInAnyBundle } from "@/lib/bundles/server";
import { assertRestrictedActivationAllowed, REGULATORY_PENDING_CODE, REGULATORY_PENDING_MESSAGE } from "@/lib/regulatory-review";
import { releaseAssetsTx, removedUrls } from "@/lib/storage-assets";
import { purgeCaseStudyImages as destroyTenantImages } from "@/lib/case-studies/service";
import { packSizeError } from "@/lib/pack-unit-price";
import { isLargePriceChange } from "@/lib/product-price-guard";
import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { Prisma } from "@prisma/client";
import { pruneTiersForBasePrice } from "@/lib/pricing/volume-pricing";
import { descriptionRuleError, foreignAssetError, productPatchSchema, productValidationBody, validateRegulatoryGate, priceCurrencyError, storedCurrencyMismatchError } from "@/lib/product-validation";
import { reconcileLowStockCrossings, resolveOpenLowStockEvents } from "@/lib/orders/low-stock-crossing";
import { withErrorHandling } from "@/lib/with-error-handling";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { auditProductEvents } from "@/lib/audit/product-audit";
import { withStorefrontChromeRefresh } from "@/lib/storefront/chrome-data";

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
  const parsed = productPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(productValidationBody(parsed.error), { status: 400 });
  }
  const input = parsed.data;

  const packErr = packSizeError(input);
  if (packErr) return NextResponse.json({ error: "validation_error", message: packErr, retryable: false, fields: { packSize: packErr }, fieldErrors: { packSize: [packErr] } }, { status: 400 });
  const priceErr = priceCurrencyError(input);
  if (priceErr) return NextResponse.json({ error: "validation_error", message: priceErr, retryable: false, fields: { price: priceErr }, fieldErrors: { price: [priceErr] } }, { status: 400 });
  const gateError = validateRegulatoryGate(input);
  if (gateError) {
    return NextResponse.json({ error: "regulatory_gate", message: gateError, retryable: false, fields: { approvedLabelUrl: gateError } }, { status: 400 });
  }

  try {
    let droppedTiers = 0;
    let droppedAssets: string[] = [];
    const product = await withTenantContext(tenantId, async (tx) => {
      // Row lock: a concurrent tier edit (price-breaks PUT) serialises with this price change.
      const locked = await tx.$queryRaw<{ priceBreaks: unknown; archivedAt: Date | null }[]>`SELECT "priceBreaks", "archivedAt" FROM "Product" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE`;
      const existing = locked.length ? { id } : null;
      if (!existing) {
        throw Object.assign(new Error("not_found"), { code: "NOT_FOUND" });
      }
      if (locked[0].archivedAt && input.isActive) {
        throw Object.assign(new Error("archived"), { code: "ARCHIVED" });
      }
      await assertRestrictedActivationAllowed(tx, tenantId, input.regulatoryClass, input.isActive); // SA-026
      const category = await tx.category.findFirst({ where: { id: input.categoryId, tenantId }, select: { id: true } });
      if (!category) {
        throw Object.assign(new Error("invalid_category"), { code: "INVALID_CATEGORY" });
      }
      if (input.sku) {
        const skuHit = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Product" WHERE "tenantId" = ${tenantId} AND "id" <> ${id} AND lower(btrim("sku")) = ${input.sku.trim().toLowerCase()} LIMIT 1`;
        if (skuHit.length) {
          throw Object.assign(new Error("duplicate_sku"), { code: "DUPLICATE_SKU" });
        }
      }
      // Deliberately does NOT touch archivedAt/stock/stockVersion here — those are owned by the
      // DELETE/restock routes respectively, never the general edit form.
      // Module 12.4: tiers at/above the new list price would be dead data; drop them in THIS tx.
      const tenantRow = await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultCurrency: true } });
      const before = await tx.product.findUnique({ where: { id }, select: { lowStockThreshold: true, price: true, images: true, approvedLabelUrl: true, description: true, currency: true } });
      // F-1416: never rewrite a stored currency silently.
      const curErr = storedCurrencyMismatchError(before?.currency, tenantRow?.defaultCurrency);
      if (curErr) throw Object.assign(new Error(curErr), { code: "CURRENCY_MISMATCH" });
      if (before && isLargePriceChange(Number(before.price), input.price) && (body as { confirmLargeChange?: unknown } | null)?.confirmLargeChange !== true) {
        throw Object.assign(new Error(`This changes the price from ${Number(before.price)} to ${input.price}.`), { code: "LARGE_PRICE_CHANGE" });
      }
      const descErr = descriptionRuleError(input.description, before?.description);
      if (descErr) throw Object.assign(new Error(descErr), { code: "BAD_DESCRIPTION" });
      // Audit C-002: only this tenant's own uploads; values already on the product are kept as-is (legacy rows never block an unrelated edit).
      const assetErr = foreignAssetError(tenantId, [...input.images, input.approvedLabelUrl], [...(before?.images ?? []), before?.approvedLabelUrl]);
      if (assetErr) throw Object.assign(new Error(assetErr), { code: "FOREIGN_ASSET" });
      const pruned = pruneTiersForBasePrice(locked[0]?.priceBreaks, input.price);
      droppedTiers = pruned.dropped;
      // F-2107: tier prices are fixed amounts, so a base-price change silently moves every surviving tier's discount (base 10 -> 20 leaves a 9.00 tier at 55% off).
      // Refuse the change until the staff member confirms the tiers, the same confirm flag as the large-change guard.
      if (before && Math.round(Number(before.price) * 100) !== Math.round(input.price * 100) && pruned.kept.length > 0 && (body as { confirmLargeChange?: unknown } | null)?.confirmLargeChange !== true) {
        throw Object.assign(new Error(`The base price changes from ${Number(before.price)} to ${input.price}, and volume tiers keep their fixed prices.`), { code: "TIERS_NEED_REVIEW" });
      }
      const updatedProduct = await tx.product.update({
        where: { id },
        data: {
          ...(pruned.dropped > 0 ? { priceBreaks: pruned.kept.length ? (pruned.kept as unknown as Prisma.InputJsonValue) : Prisma.DbNull } : {}),
          name: input.name,
          description: input.description,
          categoryId: input.categoryId,
          price: input.price,
          currency: tenantRow?.defaultCurrency ?? input.currency,
          images: input.images,
          lowStockThreshold: input.lowStockThreshold ?? null,
          sku: input.sku ?? null,
          roleTag: input.roleTag ?? null,
          regulatoryClass: input.regulatoryClass,
          approvedLabelUrl: input.regulatoryClass === "general_use" ? null : (input.approvedLabelUrl ?? null),
          requiresApplicatorCredential: input.requiresApplicatorCredential,
          stockExpiryDate: input.stockExpiryDate ? new Date(input.stockExpiryDate) : null,
          lotNumber: input.lotNumber ?? null,
          dangerousGoods: input.dangerousGoods === true,
          packLabel: input.packLabel ?? null,
          packSize: input.packSize ?? null,
          targetCrops: input.targetCrops ?? [],
          packUnit: input.packSize != null ? (input.packUnit ?? null) : null,
          taxCode: input.taxCode ?? null,
          costPrice: input.costPrice ?? null,
          activeIngredient: input.activeIngredient ?? null,
          formulation: input.formulation ?? null,
          registrationNumber: input.registrationNumber ?? null,
          registrationCountry: input.registrationCountry ?? null,
          maxQtyPerOrder: input.maxQtyPerOrder ?? null,
          maxQtyPer30Days: input.maxQtyPer30Days ?? null,
          minQtyPerOrder: input.minQtyPerOrder ?? null,
          qtyStep: input.qtyStep ?? null,
          isActive: input.isActive,
        },
      });
      // F-2139: a changed list price can leave a bundle priced above its parts; flag it so it is hidden until fixed.
      if (before && Math.round(Number(before.price) * 100) !== Math.round(input.price * 100)) await flagOverpricedBundles(tx, tenantId, id);
      // F-1302: the stage follows the new date, so a changed date is alerted afresh when it comes due and typing a date never sends one now.
      await tx.$executeRaw`UPDATE "Product" SET "expiryAlertStage" = ${expiryAlertStageFor(input.stockExpiryDate)} WHERE id = ${id} AND "tenantId" = ${tenantId}`;
      // Images / label that this edit dropped are no longer referenced: give their bytes back (files destroyed after commit).
      if (before) {
        droppedAssets = removedUrls([...before.images, before.approvedLabelUrl], [...updatedProduct.images, updatedProduct.approvedLabelUrl]);
        await releaseAssetsTx(tx, tenantId, droppedAssets);
      }
      // Threshold change can close an event; archived/inactive products never keep one open.
      if (locked[0].archivedAt || !input.isActive) {
        await resolveOpenLowStockEvents(tx, tenantId, [id]);
      } else if ((before?.lowStockThreshold ?? null) !== (input.lowStockThreshold ?? null)) {
        await reconcileLowStockCrossings(tx, tenantId, [id], { source: "restock", resolveOnly: true });
      }
      // Module 16.3 (SRS 3.14.11): "who changed a price" - audit row in the SAME transaction as the change.
      if (before && Number(before.price) !== Number(updatedProduct.price)) {
        await auditProductEvents(tx, tenantId, guardCtx.session!.user as { id: string; name?: string | null; email?: string | null }, AUDIT_ACTIONS.PRODUCT_PRICE_CHANGED, [
          { id, name: updatedProduct.name, metadata: { oldPrice: Number(before.price), newPrice: Number(updatedProduct.price) } },
        ]);
      }
      return updatedProduct;
    });
    if (droppedAssets.length) void destroyTenantImages(tenantId, droppedAssets).catch(() => undefined);
    return NextResponse.json({
      product: { ...product, price: Number(product.price) },
      droppedTiers,
      ...(droppedTiers > 0 ? { notice: `${droppedTiers} volume price tier${droppedTiers === 1 ? "" : "s"} at or above the new price ${droppedTiers === 1 ? "was" : "were"} removed.` } : {}),
    });
  } catch (err) {
    if (err instanceof Error && (err as { code?: string }).code === "NOT_FOUND") {
      return NextResponse.json({ error: "not_found", message: "Product not found.", retryable: false }, { status: 404 });
    }
    if (err instanceof Error && (err as { code?: string }).code === REGULATORY_PENDING_CODE) {
      return NextResponse.json({ error: "regulatory_review_pending", message: (err as Error).message || REGULATORY_PENDING_MESSAGE, retryable: false }, { status: 409 });
    }
    if (err instanceof Error && (err as { code?: string }).code === "ARCHIVED") {
      return NextResponse.json(
        { error: "product_archived", message: "This product is archived and cannot be set active.", retryable: false },
        { status: 409 }
      );
    }
    if (err instanceof Error && (err as { code?: string }).code === "LARGE_PRICE_CHANGE") {
      return NextResponse.json({ error: "large_price_change", message: `${err.message} That is a change of more than 50%. Confirm the new price to save.`, retryable: false }, { status: 409 });
    }
    if (err instanceof Error && (err as { code?: string }).code === "TIERS_NEED_REVIEW") {
      return NextResponse.json({ error: "large_price_change", message: `${err.message} Review the volume tiers, or confirm to keep them as they are.`, retryable: false }, { status: 409 });
    }
    if (err instanceof Error && (err as { code?: string }).code === "BAD_DESCRIPTION") {
      return NextResponse.json({ error: "validation_error", message: err.message, retryable: false, fields: { description: err.message }, fieldErrors: { description: [err.message] } }, { status: 400 });
    }
    if (err instanceof Error && (err as { code?: string }).code === "CURRENCY_MISMATCH") {
      return NextResponse.json({ error: "validation_error", message: err.message, retryable: false, fields: { price: err.message } }, { status: 409 });
    }
    if (err instanceof Error && (err as { code?: string }).code === "FOREIGN_ASSET") {
      return NextResponse.json({ error: "validation_error", message: err.message, retryable: false, fields: { images: err.message } }, { status: 400 });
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

  let droppedAssets: string[] = [];
  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.product.findFirst({ where: { id, tenantId }, select: { id: true, name: true, images: true, approvedLabelUrl: true } });
    if (!existing) return { kind: "not_found" as const };
    const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null };

    const orderItemCount = await tx.orderItem.count({ where: { productId: id } });
    // Module 12.3: a bundle constituent (BundleItem FK is RESTRICT) is archived, never hard-deleted.
    const inBundle = await isProductInAnyBundle(tx, tenantId, id);
    const reviewCount = await tx.productReview.count({ where: { productId: id } });
    if (orderItemCount > 0 || inBundle || reviewCount > 0) {
      await tx.product.update({ where: { id }, data: { archivedAt: new Date() } });
      await resolveOpenLowStockEvents(tx, tenantId, [id]);
      // Module 12.3: same transaction - FLAG referencing active bundles (needsAttention), never deactivate.
      await flagBundlesForArchivedProducts(tx, tenantId, [id]);
      // Module 9.3 deletion-sync: the dosage config has no value once its product is archived, and
      // is removed in this SAME transaction (never a separate follow-up call).
      await tx.productDosageConfig.deleteMany({ where: { productId: id, tenantId } });
      // Module 16.3 (SRS 3.14.11): "who deleted a product" - same transaction as the archive.
      await auditProductEvents(tx, tenantId, actor, AUDIT_ACTIONS.PRODUCT_ARCHIVED, [{ id, name: existing.name, metadata: { reason: "has_history" } }]);
      return { kind: "archived" as const };
    }
    // Hard delete: ProductDosageConfig.productId is ON DELETE CASCADE, removed by the database.
    await resolveOpenLowStockEvents(tx, tenantId, [id]);
    await tx.product.delete({ where: { id } });
    await removeIdFromDiscountScopes(tx, tenantId, id); // F-2115
    droppedAssets = [...existing.images, existing.approvedLabelUrl].filter((u): u is string => !!u);
    await releaseAssetsTx(tx, tenantId, droppedAssets);
    await auditProductEvents(tx, tenantId, actor, AUDIT_ACTIONS.PRODUCT_DELETED, [{ id, name: existing.name }]);
    return { kind: "deleted" as const };
  }).catch(async (err: unknown) => {
    // Any other RESTRICT FK (P2003) -> archive instead of a raw 500.
    if (err && typeof err === "object" && (err as { code?: string }).code === "P2003") {
      await withTenantContext(tenantId, async (tx) => {
        await tx.product.updateMany({ where: { id, tenantId, archivedAt: null }, data: { archivedAt: new Date() } });
        await resolveOpenLowStockEvents(tx, tenantId, [id]);
        await tx.productDosageConfig.deleteMany({ where: { productId: id, tenantId } });
        await flagBundlesForArchivedProducts(tx, tenantId, [id]);
        const named = await tx.product.findFirst({ where: { id, tenantId }, select: { name: true } });
        await auditProductEvents(tx, tenantId, guardCtx.session!.user as { id: string; name?: string | null; email?: string | null }, AUDIT_ACTIONS.PRODUCT_ARCHIVED, [{ id, name: named?.name ?? id, metadata: { reason: "has_history" } }]);
      });
      return { kind: "archived" as const };
    }
    throw err;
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
  if (droppedAssets.length) void destroyTenantImages(tenantId, droppedAssets).catch(() => undefined);
  return NextResponse.json({ archived: false, message: "Product deleted." });
}

export const GET = withErrorHandling(getHandler);
export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, withStorefrontChromeRefresh(patchHandler)));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, withStorefrontChromeRefresh(deleteHandler)));

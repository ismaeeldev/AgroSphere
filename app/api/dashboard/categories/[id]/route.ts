import { NextRequest, NextResponse } from "next/server";
import { removeIdFromDiscountScopes } from "@/lib/discounts/scope-cleanup";
import { releaseAssetsTx, removedUrls } from "@/lib/storage-assets";
import { purgeCaseStudyImages as destroyTenantImages } from "@/lib/case-studies/service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { CATEGORY_ICON_NAME_LIST } from "@/lib/category-icons";
import { withErrorHandling } from "@/lib/with-error-handling";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { categoryImageError } from "@/lib/categories/image-url";
import { normalizeCategoryName } from "@/lib/categories/normalize-name";
import { withStorefrontChromeRefresh } from "@/lib/storefront/chrome-data";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

async function patchHandler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      [...ALLOWED_ROLES],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/categories"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;
  const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null };
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? normalizeCategoryName(body.name) : "";
  const description = typeof body?.description === "string" && body.description.trim() ? body.description.trim() : null;
  const icon = typeof body?.icon === "string" ? body.icon : null;
  const image = typeof body?.image === "string" && body.image.trim() ? body.image.trim() : null;

  if (!name) {
    return NextResponse.json(
      { error: "validation_error", message: "Category name is required.", retryable: false },
      { status: 400 }
    );
  }
  if (name.length > 80) {
    return NextResponse.json(
      { error: "validation_error", message: "Category name must be 80 characters or fewer.", retryable: false },
      { status: 400 }
    );
  }
  if (description && description.length > 300) {
    return NextResponse.json(
      { error: "validation_error", message: "Description must be 300 characters or fewer.", retryable: false },
      { status: 400 }
    );
  }
  if (!icon) {
    return NextResponse.json(
      { error: "validation_error", message: "A valid icon is required.", retryable: false },
      { status: 400 }
    );
  }

  let replacedImages: string[] = [];
  try {
    const category = await withTenantContext(tenantId, async (tx) => {
      const existing = await tx.category.findFirst({ where: { tenantId, id }, select: { id: true, icon: true, image: true } });
      if (!existing) {
        throw Object.assign(new Error("not_found"), { code: "NOT_FOUND" });
      }
      // https-only, <=500 chars; an UNCHANGED legacy image value is kept so unrelated edits never fail on it.
      if (image && image !== existing.image) {
        const imageErr = categoryImageError(image, tenantId);
        if (imageErr) throw Object.assign(new Error(imageErr), { code: "INVALID_IMAGE" });
      }
      // A NEW icon must come from the curated picker; an UNCHANGED legacy icon (saved before the
      // list was finalized / since dropped from it — rendered with the HelpCircle fallback) is
      // kept as-is, so editing e.g. just the name never fails on an icon the user didn't touch.
      if (!CATEGORY_ICON_NAME_LIST.includes(icon) && icon !== existing.icon) {
        throw Object.assign(new Error("invalid_icon"), { code: "INVALID_ICON" });
      }
      // Case-insensitive duplicate check EXCLUDING this category itself (editing a category's
      // own unchanged name, or only its casing, must never self-collide).
      const duplicate = await tx.category.findFirst({
        where: { tenantId, name: { equals: name, mode: "insensitive" }, id: { not: id } },
        select: { id: true },
      });
      if (duplicate) {
        throw Object.assign(new Error("duplicate_name"), { code: "DUPLICATE_NAME" });
      }
      const updated = await tx.category.update({
        where: { id },
        data: { name, description, icon, image },
      });
      replacedImages = removedUrls([existing.image], [updated.image]);
      await releaseAssetsTx(tx, tenantId, replacedImages);
      await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.name ?? actor.email ?? "staff", tenantId, action: AUDIT_ACTIONS.CATEGORY_UPDATED, targetType: "Category", targetId: id, metadata: { name: updated.name } } });
      return updated;
    });
    if (replacedImages.length) void destroyTenantImages(tenantId, replacedImages).catch(() => undefined);
    return NextResponse.json({ category });
  } catch (err) {
    if (err instanceof Error && (err as { code?: string }).code === "NOT_FOUND") {
      return NextResponse.json(
        { error: "not_found", message: "Category not found.", retryable: false },
        { status: 404 }
      );
    }
    if (err instanceof Error && (err as { code?: string }).code === "INVALID_IMAGE") {
      return NextResponse.json({ error: "validation_error", message: err.message, retryable: false }, { status: 400 });
    }
    if (err instanceof Error && (err as { code?: string }).code === "INVALID_ICON") {
      return NextResponse.json(
        { error: "validation_error", message: "A valid icon is required.", retryable: false },
        { status: 400 }
      );
    }
    if (err instanceof Error && (err as { code?: string }).code === "DUPLICATE_NAME") {
      return NextResponse.json(
        {
          error: "duplicate_category_name",
          message: `A category named "${name}" already exists.`,
          retryable: false,
        },
        { status: 409 }
      );
    }
    if (err && typeof err === "object" && "code" in err && (err as { code?: string }).code === "P2002") {
      return NextResponse.json(
        {
          error: "duplicate_category_name",
          message: `A category named "${name}" already exists.`,
          retryable: false,
        },
        { status: 409 }
      );
    }
    throw err;
  }
}

async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      [...ALLOWED_ROLES],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/categories"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;
  const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null };
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  // Per SRS 3.4.2: the COUNT (including archived products — Category remains a live FK target
  // for archived rows) and the actual delete happen inside ONE withTenantContext transaction, so
  // a product reassignment racing the delete can't "save" a category mid-flight between the
  // count-check and the delete — either the whole thing commits atomically or neither does.
  let deletedImages: string[] = [];
  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.category.findFirst({ where: { tenantId, id }, select: { id: true, image: true } });
    if (!existing) {
      return { kind: "not_found" as const };
    }
    // Deliberately NO archivedAt filter — archived products still reference this category as a
    // live FK target, so they still block deletion, per SRS 3.4.2's explicit rule.
    const productCount = await tx.product.count({ where: { tenantId, categoryId: id } });
    if (productCount > 0) {
      const archivedCount = await tx.product.count({ where: { tenantId, categoryId: id, archivedAt: { not: null } } });
      return { kind: "in_use" as const, productCount, archivedCount };
    }
    await tx.category.delete({ where: { id } });
    await removeIdFromDiscountScopes(tx, tenantId, id); // F-2115
    await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.name ?? actor.email ?? "staff", tenantId, action: AUDIT_ACTIONS.CATEGORY_DELETED, targetType: "Category", targetId: id, metadata: {} } });
    deletedImages = existing.image ? [existing.image] : [];
    await releaseAssetsTx(tx, tenantId, deletedImages);
    return { kind: "deleted" as const };
  }).catch(async (err: unknown) => {
    // FK violation (a product attached after the count, or another referencing row): in use. Recount
    // for real instead of fabricating numbers.
    if (err && typeof err === "object" && (err as { code?: string }).code === "P2003") {
      const counts = await withTenantContext(tenantId, async (tx) => ({
        productCount: await tx.product.count({ where: { tenantId, categoryId: id } }),
        archivedCount: await tx.product.count({ where: { tenantId, categoryId: id, archivedAt: { not: null } } }),
      }));
      return { kind: "in_use" as const, ...counts };
    }
    throw err;
  });

  if (result.kind === "not_found") {
    return NextResponse.json(
      { error: "not_found", message: "Category not found.", retryable: false },
      { status: 404 }
    );
  }
  if (result.kind === "in_use") {
    return NextResponse.json(
      {
        error: "category_in_use",
        message: `${result.productCount} ${result.productCount === 1 ? "product uses" : "products use"} this category${result.archivedCount > 0 ? ` (including ${result.archivedCount} archived)` : ""} — reassign or permanently delete ${result.productCount === 1 ? "it" : "them"} first.`,
        retryable: false,
        meta: { productCount: result.productCount, archivedCount: result.archivedCount, categoryId: id },
      },
      { status: 409 }
    );
  }
  if (deletedImages.length) void destroyTenantImages(tenantId, deletedImages).catch(() => undefined);
  return NextResponse.json({ success: true });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, withStorefrontChromeRefresh(patchHandler)));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, withStorefrontChromeRefresh(deleteHandler)));

import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { CATEGORY_ICON_NAME_LIST } from "@/lib/category-icons";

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
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const description = typeof body?.description === "string" && body.description.trim() ? body.description.trim() : null;
  const icon = typeof body?.icon === "string" ? body.icon : null;
  const image = typeof body?.image === "string" && body.image.trim() ? body.image.trim() : null;

  if (!name) {
    return NextResponse.json(
      { error: "validation_error", message: "Category name is required.", retryable: false },
      { status: 400 }
    );
  }
  if (!icon) {
    return NextResponse.json(
      { error: "validation_error", message: "A valid icon is required.", retryable: false },
      { status: 400 }
    );
  }

  try {
    const category = await withTenantContext(tenantId, async (tx) => {
      const existing = await tx.category.findFirst({ where: { tenantId, id }, select: { id: true, icon: true } });
      if (!existing) {
        throw Object.assign(new Error("not_found"), { code: "NOT_FOUND" });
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
      return tx.category.update({
        where: { id },
        data: { name, description, icon, image },
      });
    });
    return NextResponse.json({ category });
  } catch (err) {
    if (err instanceof Error && (err as { code?: string }).code === "NOT_FOUND") {
      return NextResponse.json(
        { error: "not_found", message: "Category not found.", retryable: false },
        { status: 404 }
      );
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
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  // Per SRS 3.4.2: the COUNT (including archived products — Category remains a live FK target
  // for archived rows) and the actual delete happen inside ONE withTenantContext transaction, so
  // a product reassignment racing the delete can't "save" a category mid-flight between the
  // count-check and the delete — either the whole thing commits atomically or neither does.
  const result = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.category.findFirst({ where: { tenantId, id }, select: { id: true } });
    if (!existing) {
      return { kind: "not_found" as const };
    }
    // Deliberately NO archivedAt filter — archived products still reference this category as a
    // live FK target, so they still block deletion, per SRS 3.4.2's explicit rule.
    const productCount = await tx.product.count({ where: { tenantId, categoryId: id } });
    if (productCount > 0) {
      return { kind: "in_use" as const, productCount };
    }
    await tx.category.delete({ where: { id } });
    return { kind: "deleted" as const };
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
        message: `${result.productCount} ${result.productCount === 1 ? "product uses" : "products use"} this category — reassign or archive ${result.productCount === 1 ? "it" : "them"} first.`,
        retryable: false,
        meta: { productCount: result.productCount, categoryId: id },
      },
      { status: 409 }
    );
  }
  return NextResponse.json({ success: true });
}

export const PATCH = withCsrfCheck(null, patchHandler);
export const DELETE = withCsrfCheck(null, deleteHandler);

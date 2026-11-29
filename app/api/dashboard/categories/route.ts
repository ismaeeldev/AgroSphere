import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { CATEGORY_ICON_NAME_LIST } from "@/lib/category-icons";
import { withErrorHandling } from "@/lib/with-error-handling";
import { categoryImageError } from "@/lib/categories/image-url";
import { normalizeCategoryName } from "@/lib/categories/normalize-name";
import { withStorefrontChromeRefresh } from "@/lib/storefront/chrome-data";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

// GET — list categories for /dashboard/categories' card grid, with LIVE (not cached) active
// product counts per SRS 3.4.1. One grouped COUNT query, not N+1 per-category queries.
async function GETImpl(req: NextRequest) {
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

  const categories = await withTenantContext(tenantId, async (tx) => {
    const cats = await tx.category.findMany({
      where: { tenantId },
      orderBy: { name: "asc" },
      take: 1000,
    });
    const counts = await tx.product.groupBy({
      by: ["categoryId"],
      where: { tenantId, archivedAt: null, categoryId: { in: cats.map((c) => c.id) } },
      _count: { _all: true },
    });
    const countByCategory = new Map(counts.map((c) => [c.categoryId, c._count._all]));
    return cats.map((c) => ({ ...c, productCount: countByCategory.get(c.id) ?? 0 }));
  });

  return NextResponse.json({ categories });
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
      "/dashboard/categories"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;
  const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null };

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
  const imageErr = image ? categoryImageError(image, tenantId) : null;
  if (imageErr) {
    return NextResponse.json({ error: "validation_error", message: imageErr, retryable: false }, { status: 400 });
  }
  // Icon must be one of the curated picker values — "required... NOT free text" per SRS 3.4.1.
  if (!icon || !CATEGORY_ICON_NAME_LIST.includes(icon)) {
    return NextResponse.json(
      { error: "validation_error", message: "A valid icon is required.", retryable: false },
      { status: 400 }
    );
  }

  try {
    const category = await withTenantContext(tenantId, async (tx) => {
      // Real, DB-level enforcement — NOT application-only. The duplicate check below is a
      // courtesy for a clean error message; the actual guarantee is the functional unique index
      // (category_tenant_name_lower_idx on (tenantId, lower(name))), which the INSERT below can
      // still violate even if this SELECT somehow raced past a concurrent insert of the same
      // name — caught below as a P2010/unique-violation fallback.
      const existing = await tx.category.findFirst({
        where: { tenantId, name: { equals: name, mode: "insensitive" } },
        select: { id: true },
      });
      if (existing) {
        throw Object.assign(new Error("duplicate_name"), { code: "DUPLICATE_NAME" });
      }
      const created = await tx.category.create({
        data: { tenantId, name, description, icon, image },
      });
      await tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.name ?? actor.email ?? "staff", tenantId, action: AUDIT_ACTIONS.CATEGORY_CREATED, targetType: "Category", targetId: created.id, metadata: { name: created.name } } });
      return created;
    });
    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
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
    // Prisma maps a Postgres unique_violation (23505) to P2002 — this is the real DB-level
    // backstop catching a race the app-level SELECT-then-INSERT check above missed (two
    // concurrent creates of the same case-insensitive name hitting category_tenant_name_lower_idx).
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

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, withStorefrontChromeRefresh(postHandler)));

export const GET = withErrorHandling(GETImpl);

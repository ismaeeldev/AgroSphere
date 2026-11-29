import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";
import { normalizeCategoryName } from "@/lib/categories/normalize-name";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

// GET /api/dashboard/categories/check-name?name=Fungicides&excludeId=abc — live, debounced,
// case-insensitive duplicate-name check for the create/edit Dialog's inline validation. This is
// a UX convenience only; the actual enforcement is the DB-level functional unique index plus the
// same check re-run inside POST/PATCH's own transaction (see those routes) — a bypass of this
// endpoint can never create a real duplicate.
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

  const name = normalizeCategoryName(req.nextUrl.searchParams.get("name") ?? "");
  const excludeId = req.nextUrl.searchParams.get("excludeId") ?? undefined;

  if (!name) {
    return NextResponse.json({ isDuplicate: false });
  }

  const existing = await withTenantContext(tenantId, (tx) =>
    tx.category.findFirst({
      where: {
        tenantId,
        name: { equals: name, mode: "insensitive" },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    })
  );

  return NextResponse.json({ isDuplicate: !!existing });
}

export const GET = withErrorHandling(GETImpl);

import { flagBundlesForArchivedProducts } from "@/lib/bundles/server";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

// Module 6.4 — bulk activate/deactivate/archive over a list of ids, per the UI Reference's bulk
// toolbar ("activate/deactivate/archive — restock is NOT bulk-offered, since a restock quantity
// is inherently per-product"). Deliberately NOT a bulk hard-delete route — hard delete is a
// per-product, order-history-gated action (see [id]/route.ts's DELETE) and is never bulk-offered,
// so there is no mixed-selection hard-delete-skip-some-rows scenario to handle in THIS route; the
// UI never exposes a bulk delete button at all.
const schema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1),
  action: z.enum(["activate", "deactivate", "archive"]),
});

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
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation_error", message: "A valid list of product ids and an action are required.", retryable: false },
      { status: 400 }
    );
  }
  const { ids, action } = parsed.data;

  // Applied within ONE withTenantContext call — each id is checked for tenant ownership via the
  // WHERE tenantId clause itself (RLS ALSO enforces this independently), so an id belonging to
  // another tenant simply matches zero rows rather than being silently cross-tenant-mutated.
  const { count, skippedRestricted } = await withTenantContext(tenantId, async (tx) => {
    if (action === "activate") {
      // Regulatory gate (SRS 3.3.2), same rule as validateRegulatoryGate on create/edit: a
      // restricted_use product with no approvedLabelUrl can NEVER be activated — not via the edit
      // form, and not via this bulk/row-level path either. Those rows are excluded from the
      // update in the same statement (no read-then-write gap) and reported back as skipped.
      const res = await tx.product.updateMany({
        where: {
          id: { in: ids },
          tenantId,
          NOT: { regulatoryClass: "restricted_use", approvedLabelUrl: null },
        },
        data: { isActive: true },
      });
      const blocked = await tx.product.count({
        where: { id: { in: ids }, tenantId, regulatoryClass: "restricted_use", approvedLabelUrl: null },
      });
      return { count: res.count, skippedRestricted: blocked };
    }
    if (action === "deactivate") {
      const res = await tx.product.updateMany({
        where: { id: { in: ids }, tenantId },
        data: { isActive: false },
      });
      return { count: res.count, skippedRestricted: 0 };
    }
    // archive: always safe regardless of order history — only hard delete is order-history-gated.
    // Sets archivedAt only, matching the single-product DELETE route's archive branch exactly
    // (archivedAt is distinct from isActive — see Product.archivedAt's schema doc comment).
    // archivedAt: null — re-archiving an already-archived row must not overwrite its original
    // archive timestamp.
    const res = await tx.product.updateMany({
      where: { id: { in: ids }, tenantId, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    // Module 9.3 deletion-sync, same transaction: drop dosage config of every archived product
    // (including ones archived earlier whose config somehow survived).
    await tx.productDosageConfig.deleteMany({ where: { tenantId, productId: { in: ids } } });
    // Module 12.3: same transaction - flag (never deactivate) bundles referencing an archived product.
    await flagBundlesForArchivedProducts(tx, tenantId, ids);
    return { count: res.count, skippedRestricted: 0 };
  });

  return NextResponse.json({ updatedCount: count, skippedRestricted });
}

export const POST = withCsrfCheck(null, postHandler);

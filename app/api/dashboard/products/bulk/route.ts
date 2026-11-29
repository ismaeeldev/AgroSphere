import { flagBundlesForArchivedProducts } from "@/lib/bundles/server";
import { restrictedLicenceProblem } from "@/lib/regulatory-review";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { reconcileLowStockCrossings, resolveOpenLowStockEvents } from "@/lib/orders/low-stock-crossing";
import { withErrorHandling } from "@/lib/with-error-handling";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { auditProductEvents } from "@/lib/audit/product-audit";
import { withStorefrontChromeRefresh } from "@/lib/storefront/chrome-data";

const ALLOWED_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

// Module 6.4 — bulk activate/deactivate/archive over a list of ids, per the UI Reference's bulk
// toolbar ("activate/deactivate/archive — restock is NOT bulk-offered, since a restock quantity
// is inherently per-product"). Deliberately NOT a bulk hard-delete route — hard delete is a
// per-product, order-history-gated action (see [id]/route.ts's DELETE) and is never bulk-offered,
// so there is no mixed-selection hard-delete-skip-some-rows scenario to handle in THIS route; the
// UI never exposes a bulk delete button at all.
const schema = z.object({
  // Bounded: an unbounded id list becomes an unbounded `IN (...)` statement (cheap DoS). 5000 = the product list's own load cap.
  ids: z.array(z.string().trim().min(1).max(64)).min(1).max(5000),
  action: z.enum(["activate", "deactivate", "archive", "restore"]),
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
      const reviewRow = await tx.tenant.findUnique({ where: { id: tenantId }, select: { regulatoryReviewStatus: true, dealerLicenceNo: true, dealerLicenceExpiry: true, isDemo: true } });
      // F-1747: restricted-use products also stay inactive without a valid dealer licence on file (the demo tenant is exempt).
      const reviewPending = reviewRow?.regulatoryReviewStatus === "pending" || (!!reviewRow && !reviewRow.isDemo && restrictedLicenceProblem(reviewRow.dealerLicenceNo, reviewRow.dealerLicenceExpiry) !== null);
      const res = await tx.product.updateMany({
        where: {
          id: { in: ids },
          tenantId,
          archivedAt: null, // an archived product must be restored first, not silently flagged active
          NOT: [
            { regulatoryClass: "restricted_use", approvedLabelUrl: null },
            // SA-026: restricted_use stays inactive while the tenant's regulatory review is pending.
            ...(reviewPending ? [{ regulatoryClass: "restricted_use" as const }] : []),
          ],
        },
        data: { isActive: true },
      });
      const blocked = await tx.product.count({
        where: { id: { in: ids }, tenantId, regulatoryClass: "restricted_use", ...(reviewPending ? {} : { approvedLabelUrl: null }) },
      });
      return { count: res.count, skippedRestricted: blocked };
    }
    if (action === "deactivate") {
      const res = await tx.product.updateMany({
        where: { id: { in: ids }, tenantId, archivedAt: null },
        data: { isActive: false },
      });
      await resolveOpenLowStockEvents(tx, tenantId, ids);
      return { count: res.count, skippedRestricted: 0 };
    }
    // archive: always safe regardless of order history — only hard delete is order-history-gated.
    // Sets archivedAt only, matching the single-product DELETE route's archive branch exactly
    // (archivedAt is distinct from isActive — see Product.archivedAt's schema doc comment).
    // archivedAt: null — re-archiving an already-archived row must not overwrite its original
    // archive timestamp.
    if (action === "restore") {
      // Brings an archived product back into the catalog as INACTIVE: the owner re-checks price, stock and
      // label before it goes live again. (Dosage config removed at archive time and bundle attention flags
      // are intentionally not auto-restored - the owner reviews them.)
      const res = await tx.product.updateMany({
        where: { id: { in: ids }, tenantId, archivedAt: { not: null } },
        data: { archivedAt: null, isActive: false },
      });
      await reconcileLowStockCrossings(tx, tenantId, ids, { source: "restock", resolveOnly: true });
      return { count: res.count, skippedRestricted: 0 };
    }
    // Module 16.3 (SRS 3.14.11): one audit row per product actually archived, same transaction.
    const toArchive = await tx.product.findMany({ where: { id: { in: ids }, tenantId, archivedAt: null }, select: { id: true, name: true } });
    const res = await tx.product.updateMany({
      where: { id: { in: ids }, tenantId, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    await auditProductEvents(tx, tenantId, guardCtx.session!.user as { id: string; name?: string | null; email?: string | null }, AUDIT_ACTIONS.PRODUCT_ARCHIVED, toArchive.map((x) => ({ id: x.id, name: x.name, metadata: { via: "bulk" } })));
    // Module 9.3 deletion-sync, same transaction: drop dosage config of every archived product
    // (including ones archived earlier whose config somehow survived).
    await tx.productDosageConfig.deleteMany({ where: { tenantId, productId: { in: ids } } });
    await resolveOpenLowStockEvents(tx, tenantId, ids);
    // Module 12.3: same transaction - flag (never deactivate) bundles referencing an archived product.
    await flagBundlesForArchivedProducts(tx, tenantId, ids);
    return { count: res.count, skippedRestricted: 0 };
  });

  return NextResponse.json({ updatedCount: count, skippedRestricted });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, withStorefrontChromeRefresh(postHandler)));

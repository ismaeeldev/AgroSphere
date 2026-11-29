import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { parseBundleInput } from "@/lib/bundles/shared";
import { withTenantContext } from "@/lib/auth-db";
import { wholeAmountCurrencyError } from "@/lib/product-validation";
import { deleteBundle, replaceConstituent, retireBundle, setBundleActive, updateBundle } from "@/lib/bundles/server";
import { bundleApiError, guardBundlesRoute, ruleErrorResponse } from "@/lib/bundles/route-guard";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

// PATCH body: { action: "update", ...BundleInput } | { action: "replace", oldProductId, newProductId }
//           | { action: "retire" } | { action: "activate" } | { action: "deactivate" }
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await (args[0] as Ctx).params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return bundleApiError(400, "validation_error", "Invalid request.");
  try {
    switch (body.action) {
      case "update": {
        const parsed = parseBundleInput(body);
        if (!parsed.ok) return bundleApiError(400, "validation_error", parsed.message, { field: parsed.field });
        // F-2102: a zero-decimal store currency takes a whole-number bundle price.
        const cur = await withTenantContext(guard.tenantId, (tx) => tx.tenant.findUnique({ where: { id: guard.tenantId }, select: { defaultCurrency: true } }));
        const curErr = wholeAmountCurrencyError(parsed.data.price, cur?.defaultCurrency ?? "USD", "Bundle price");
        if (curErr) return bundleApiError(400, "validation_error", curErr, { field: "price" });
        await updateBundle(guard.tenantId, id, parsed.data);
        await writeTenantAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.BUNDLE_UPDATED, { type: "Bundle", id }, { name: parsed.data.name, price: parsed.data.price, constituents: parsed.data.items.length });
        return NextResponse.json({ ok: true });
      }
      case "replace": {
        if (typeof body.oldProductId !== "string" || typeof body.newProductId !== "string") {
          return bundleApiError(400, "validation_error", "Choose the product to replace and its replacement.");
        }
        const replaced = await replaceConstituent(guard.tenantId, id, body.oldProductId, body.newProductId);
        await writeTenantAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.BUNDLE_UPDATED, { type: "Bundle", id }, { replacedProductId: body.oldProductId, withProductId: body.newProductId });
        return NextResponse.json({ ok: true, ...replaced });
      }
      case "retire":
        await retireBundle(guard.tenantId, id);
        await writeTenantAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.BUNDLE_STATUS_CHANGED, { type: "Bundle", id }, { status: "retired" });
        return NextResponse.json({ ok: true });
      case "activate":
      case "deactivate":
        await setBundleActive(guard.tenantId, id, body.action === "activate");
        await writeTenantAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.BUNDLE_STATUS_CHANGED, { type: "Bundle", id }, { status: body.action === "activate" ? "active" : "inactive" });
        return NextResponse.json({ ok: true });
      default:
        return bundleApiError(400, "validation_error", "Unknown action.");
    }
  } catch (err) {
    const res = ruleErrorResponse(err);
    if (res) return res;
    throw err;
  }
}

async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await (args[0] as Ctx).params;
  try {
    const r = await deleteBundle(guard.tenantId, id);
    await writeTenantAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.BUNDLE_DELETED, { type: "Bundle", id }, { outcome: r.kind });
    return NextResponse.json({
      deleted: r.kind === "deleted",
      deactivated: r.kind === "deactivated",
      message: r.kind === "deleted" ? "Bundle deleted." : "This bundle has order history, so it was deactivated instead of deleted.",
    });
  } catch (err) {
    const res = ruleErrorResponse(err);
    if (res) return res;
    throw err;
  }
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));

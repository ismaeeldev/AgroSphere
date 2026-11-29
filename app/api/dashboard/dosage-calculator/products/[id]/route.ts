import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { dosageApiError, guardDosageRoute } from "@/lib/dosage/route-guard";
import { toConfigDTO, toConfigWriteData } from "@/lib/dosage/queries";
import { parseDosageConfigInput } from "@/lib/dosage/shared";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

// [id] is the ProductDosageConfig id. PATCH edits dose/unit/description only: the product link is
// fixed for the lifetime of a config row (productId in the body is rejected as an unknown key).
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { id } = await params;
  const parsed = parseDosageConfigInput(await req.json().catch(() => null), { requireProductId: false });
  if (!parsed.ok) return dosageApiError(400, "validation_error", parsed.message);
  const { productId: _ignored, ...fields } = parsed.value;
  void _ignored;
  const row = await withTenantContext(tenantId, async (tx) => {
    const res = await tx.productDosageConfig.updateMany({ where: { id, tenantId }, data: toConfigWriteData(fields) });
    if (res.count === 0) return null;
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId, action: AUDIT_ACTIONS.DOSAGE_CONFIG_UPDATED, targetType: "ProductDosageConfig", targetId: id, metadata: { changed: Object.keys(fields) } },
    });
    return tx.productDosageConfig.findFirst({
      where: { id, tenantId },
      include: { product: { select: { id: true, name: true, images: true } } },
    });
  });
  if (!row) return dosageApiError(404, "not_found", "Dosage config not found.");
  return NextResponse.json({ config: toConfigDTO(row) });
}

async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const res = await withTenantContext(guard.tenantId, async (tx) => {
    const del = await tx.productDosageConfig.deleteMany({ where: { id, tenantId: guard.tenantId } });
    if (del.count > 0) {
      await tx.auditLog.create({
        data: { actorUserId: guard.actor.id, actorNameSnapshot: guard.actor.nameSnapshot, tenantId: guard.tenantId, action: AUDIT_ACTIONS.DOSAGE_CONFIG_DELETED, targetType: "ProductDosageConfig", targetId: id, metadata: {} },
      });
    }
    return del;
  });
  if (res.count === 0) return dosageApiError(404, "not_found", "Dosage config not found.");
  return NextResponse.json({ deleted: true });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));

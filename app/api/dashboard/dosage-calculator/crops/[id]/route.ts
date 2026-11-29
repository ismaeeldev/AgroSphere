import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { dosageApiError, guardDosageRoute } from "@/lib/dosage/route-guard";
import { toCropDTO } from "@/lib/dosage/queries";
import { parseCropInput } from "@/lib/dosage/shared";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

type Ctx = { params: Promise<{ id: string }> };

async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { id } = await params;
  const existing = await withTenantContext(tenantId, (tx) => tx.cropOption.findFirst({ where: { id, tenantId }, select: { icon: true } }));
  if (!existing) return dosageApiError(404, "not_found", "Crop not found.");
  const parsed = parseCropInput(await req.json().catch(() => null), existing.icon);
  if (!parsed.ok) return dosageApiError(400, "validation_error", parsed.message);
  const input = parsed.value;
  try {
    const row = await withTenantContext(tenantId, async (tx) => {
      const res = await tx.cropOption.updateMany({ where: { id, tenantId }, data: input });
      if (res.count === 0) return null;
      await tx.auditLog.create({
        data: { actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId, action: AUDIT_ACTIONS.DOSAGE_CROP_UPDATED, targetType: "CropOption", targetId: id, metadata: { changed: Object.keys(input) } },
      });
      return tx.cropOption.findFirst({ where: { id, tenantId } });
    });
    if (!row) return dosageApiError(404, "not_found", "Crop not found.");
    return NextResponse.json({ crop: toCropDTO(row) });
  } catch (err) {
    if (err && typeof err === "object" && (err as { code?: string }).code === "P2002") {
      return dosageApiError(409, "duplicate_crop_name", `A crop named "${input.name}" already exists.`);
    }
    throw err;
  }
}

async function deleteHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const res = await withTenantContext(guard.tenantId, async (tx) => {
    const del = await tx.cropOption.deleteMany({ where: { id, tenantId: guard.tenantId } });
    if (del.count > 0) {
      await tx.auditLog.create({
        data: { actorUserId: guard.actor.id, actorNameSnapshot: guard.actor.nameSnapshot, tenantId: guard.tenantId, action: AUDIT_ACTIONS.DOSAGE_CROP_DELETED, targetType: "CropOption", targetId: id, metadata: {} },
      });
    }
    return del;
  });
  if (res.count === 0) return dosageApiError(404, "not_found", "Crop not found.");
  return NextResponse.json({ deleted: true });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));

import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { dosageApiError, guardDosageRoute } from "@/lib/dosage/route-guard";
import { toCropDTO } from "@/lib/dosage/queries";
import { parseCropInput } from "@/lib/dosage/shared";

type Ctx = { params: Promise<{ id: string }> };

async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const { id } = await params;
  const parsed = parseCropInput(await req.json().catch(() => null));
  if (!parsed.ok) return dosageApiError(400, "validation_error", parsed.message);
  const input = parsed.value;
  try {
    const row = await withTenantContext(tenantId, async (tx) => {
      const res = await tx.cropOption.updateMany({ where: { id, tenantId }, data: input });
      if (res.count === 0) return null;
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
  const res = await withTenantContext(guard.tenantId, (tx) => tx.cropOption.deleteMany({ where: { id, tenantId: guard.tenantId } }));
  if (res.count === 0) return dosageApiError(404, "not_found", "Crop not found.");
  return NextResponse.json({ deleted: true });
}

export const PATCH = withCsrfCheck(null, patchHandler);
export const DELETE = withCsrfCheck(null, deleteHandler);

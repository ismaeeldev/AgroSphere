import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { dosageApiError, guardDosageRoute } from "@/lib/dosage/route-guard";
import { toConfigDTO } from "@/lib/dosage/queries";
import { parseDosageConfigInput } from "@/lib/dosage/shared";

type Ctx = { params: Promise<{ id: string }> };

// [id] is the ProductDosageConfig id. PATCH edits dose/unit/description only: the product link is
// fixed for the lifetime of a config row (productId in the body is rejected as an unknown key).
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as Ctx;
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const { id } = await params;
  const parsed = parseDosageConfigInput(await req.json().catch(() => null), { requireProductId: false });
  if (!parsed.ok) return dosageApiError(400, "validation_error", parsed.message);
  const { baseDoseValue, baseDoseUnit, description } = parsed.value;
  const row = await withTenantContext(tenantId, async (tx) => {
    const res = await tx.productDosageConfig.updateMany({ where: { id, tenantId }, data: { baseDoseValue, baseDoseUnit, description } });
    if (res.count === 0) return null;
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
  const res = await withTenantContext(guard.tenantId, (tx) =>
    tx.productDosageConfig.deleteMany({ where: { id, tenantId: guard.tenantId } })
  );
  if (res.count === 0) return dosageApiError(404, "not_found", "Dosage config not found.");
  return NextResponse.json({ deleted: true });
}

export const PATCH = withCsrfCheck(null, patchHandler);
export const DELETE = withCsrfCheck(null, deleteHandler);

import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { dosageApiError, guardDosageRoute } from "@/lib/dosage/route-guard";
import { listDosageConfigsForDashboard, listUnconfiguredProducts, toConfigDTO } from "@/lib/dosage/queries";
import { parseDosageConfigInput } from "@/lib/dosage/shared";

const ALREADY_CONFIGURED = "This product already has dosage config — edit the existing entry instead.";

// GET - the configured table rows and the "Products without dosage config" nudge list.
export async function GET(req: NextRequest) {
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const result = await withTenantContext(tenantId, async (tx) => ({
    configs: await listDosageConfigsForDashboard(tx, tenantId),
    unconfigured: await listUnconfiguredProducts(tx, tenantId),
  }));
  return NextResponse.json(result);
}

async function postHandler(req: NextRequest) {
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const parsed = parseDosageConfigInput(await req.json().catch(() => null), { requireProductId: true });
  if (!parsed.ok) return dosageApiError(400, "validation_error", parsed.message);
  const input = parsed.value;
  try {
    const result = await withTenantContext(tenantId, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: input.productId, tenantId, archivedAt: null },
        select: { id: true },
      });
      if (!product) return { kind: "no_product" as const };
      const existing = await tx.productDosageConfig.findFirst({ where: { productId: input.productId }, select: { id: true } });
      if (existing) return { kind: "exists" as const };
      const row = await tx.productDosageConfig.create({
        data: { tenantId, ...input },
        include: { product: { select: { id: true, name: true, images: true } } },
      });
      return { kind: "ok" as const, row };
    });
    if (result.kind === "no_product") return dosageApiError(400, "validation_error", "Selected product was not found.");
    if (result.kind === "exists") return dosageApiError(409, "already_configured", ALREADY_CONFIGURED);
    return NextResponse.json({ config: toConfigDTO(result.row) }, { status: 201 });
  } catch (err) {
    if (err && typeof err === "object" && (err as { code?: string }).code === "P2002") {
      return dosageApiError(409, "already_configured", ALREADY_CONFIGURED);
    }
    throw err;
  }
}

export const POST = withCsrfCheck(null, postHandler);

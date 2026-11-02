import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { dosageApiError, guardDosageRoute } from "@/lib/dosage/route-guard";
import { listCrops, toCropDTO } from "@/lib/dosage/queries";
import { MAX_CROPS, parseCropInput } from "@/lib/dosage/shared";

export async function GET(req: NextRequest) {
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const crops = await withTenantContext(guard.tenantId, (tx) => listCrops(tx, guard.tenantId));
  return NextResponse.json({ crops });
}

async function postHandler(req: NextRequest) {
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const parsed = parseCropInput(await req.json().catch(() => null));
  if (!parsed.ok) return dosageApiError(400, "validation_error", parsed.message);
  const input = parsed.value;
  try {
    const result = await withTenantContext(tenantId, async (tx) => {
      const count = await tx.cropOption.count({ where: { tenantId } });
      if (count >= MAX_CROPS) return { kind: "limit" as const };
      const row = await tx.cropOption.create({ data: { tenantId, ...input } });
      return { kind: "ok" as const, row };
    });
    if (result.kind === "limit") return dosageApiError(409, "crop_limit", `You can have at most ${MAX_CROPS} crops.`);
    return NextResponse.json({ crop: toCropDTO(result.row) }, { status: 201 });
  } catch (err) {
    if (err && typeof err === "object" && (err as { code?: string }).code === "P2002") {
      return dosageApiError(409, "duplicate_crop_name", `A crop named "${input.name}" already exists.`);
    }
    throw err;
  }
}

export const POST = withCsrfCheck(null, postHandler);

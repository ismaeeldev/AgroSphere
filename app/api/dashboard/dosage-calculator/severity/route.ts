import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { dosageApiError, guardDosageRoute } from "@/lib/dosage/route-guard";
import { getSeverityMultiplier, TENANT_SEVERITY_SELECT, type TenantSeverityFields } from "@/lib/dosage/severity";
import { parseSeverityInput, SEVERITY_LEVELS, type SeverityInput } from "@/lib/dosage/shared";

function toDTO(t: TenantSeverityFields): SeverityInput {
  const out = {} as SeverityInput;
  for (const level of SEVERITY_LEVELS) out[level] = getSeverityMultiplier(t, level);
  return out;
}

export async function GET(req: NextRequest) {
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const tenant = await withTenantContext(guard.tenantId, (tx) =>
    tx.tenant.findUnique({ where: { id: guard.tenantId }, select: TENANT_SEVERITY_SELECT })
  );
  if (!tenant) return dosageApiError(404, "not_found", "Tenant not found.");
  return NextResponse.json({ severity: toDTO(tenant) });
}

// PATCH only - updates the 3 fixed Tenant fields together in one statement. A plain field update:
// no recalculation, cache purge or side effect touches anything already computed from old values.
async function patchHandler(req: NextRequest) {
  const guard = await guardDosageRoute(req);
  if (!guard.ok) return guard.response;
  const parsed = parseSeverityInput(await req.json().catch(() => null));
  if (!parsed.ok) return dosageApiError(400, "validation_error", parsed.message, { field: parsed.field });
  const v = parsed.value;
  const tenant = await withTenantContext(guard.tenantId, (tx) =>
    tx.tenant.update({
      where: { id: guard.tenantId },
      data: { severityMultiplierLow: v.low, severityMultiplierModerate: v.moderate, severityMultiplierSevere: v.severe },
      select: TENANT_SEVERITY_SELECT,
    })
  );
  return NextResponse.json({ severity: toDTO(tenant) });
}

export const PATCH = withCsrfCheck(null, patchHandler);

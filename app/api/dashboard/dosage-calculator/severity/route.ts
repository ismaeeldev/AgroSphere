import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { dosageApiError, guardDosageRoute } from "@/lib/dosage/route-guard";
import { getSeverityMultiplier, TENANT_SEVERITY_SELECT, type TenantSeverityFields } from "@/lib/dosage/severity";
import { parseSeverityInput, SEVERITY_LEVELS, type SeverityInput } from "@/lib/dosage/shared";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

function toDTO(t: TenantSeverityFields): SeverityInput {
  const out = {} as SeverityInput;
  for (const level of SEVERITY_LEVELS) out[level] = getSeverityMultiplier(t, level);
  return out;
}

async function GETImpl(req: NextRequest) {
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
  const tenant = await withTenantContext(guard.tenantId, async (tx) => {
    const updated = await tx.tenant.update({
      where: { id: guard.tenantId },
      data: { severityMultiplierLow: v.low, severityMultiplierModerate: v.moderate, severityMultiplierSevere: v.severe },
      select: TENANT_SEVERITY_SELECT,
    });
    await tx.auditLog.create({
      data: { actorUserId: guard.actor.id, actorNameSnapshot: guard.actor.nameSnapshot, tenantId: guard.tenantId, action: AUDIT_ACTIONS.DOSAGE_SEVERITY_UPDATED, targetType: "Tenant", targetId: guard.tenantId, metadata: { low: v.low, moderate: v.moderate, severe: v.severe } },
    });
    return updated;
  });
  return NextResponse.json({ severity: toDTO(tenant) });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));

export const GET = withErrorHandling(GETImpl);

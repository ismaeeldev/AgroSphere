import { DEMO_SUBDOMAIN } from "@/lib/demo/constants";
import { withTenantContext } from "@/lib/auth-db";

// Demo store only: diagnosis needs a signed-in customer and each customer gets ONE scan. Real tenants never reach this code.

export const DEMO_DIAGNOSIS_MESSAGES = {
  signInRequired: "Please sign in or create a free account to try the diagnosis on the demo store.",
  scanUsed: "You have used your free demo scan. The demo allows one diagnosis per account.",
} as const;

/** The only place that decides "is this the demo store" for diagnosis rules. */
export function isDemoTenantSubdomain(subdomain: string | null | undefined): boolean {
  return subdomain === DEMO_SUBDOMAIN;
}

export type DemoGate =
  | { kind: "open" }
  | { kind: "sign_in_required" }
  | { kind: "used"; disease: string | null; usedAt: string };

/** Atomic claim of the customer's one scan: the unique (tenantId, userId) row means a concurrent second insert loses (P2002). */
export async function claimDemoScan(tenantId: string, userId: string): Promise<boolean> {
  try {
    await withTenantContext(tenantId, (tx) => tx.demoDiagnosisUse.create({ data: { tenantId, userId } }));
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return false;
    throw e;
  }
}

/** Give the scan back when no diagnosis was produced (validation, vendor or cap failure): a failed attempt must not burn the only scan. */
export async function releaseDemoScan(tenantId: string, userId: string): Promise<void> {
  await withTenantContext(tenantId, (tx) => tx.demoDiagnosisUse.deleteMany({ where: { tenantId, userId, diagnosisRequestId: null } })).catch(() => undefined);
}

export async function attachDemoScanResult(tenantId: string, userId: string, diagnosisRequestId: string): Promise<void> {
  await withTenantContext(tenantId, (tx) => tx.demoDiagnosisUse.updateMany({ where: { tenantId, userId }, data: { diagnosisRequestId } })).catch(() => undefined);
}

/** What the /diagnose page shows on the demo store. */
export async function getDemoGate(tenantId: string, userId: string | null): Promise<DemoGate> {
  if (!userId) return { kind: "sign_in_required" };
  const use = await withTenantContext(tenantId, async (tx) => {
    const u = await tx.demoDiagnosisUse.findUnique({ where: { tenantId_userId: { tenantId, userId } } });
    if (!u) return null;
    const req = u.diagnosisRequestId ? await tx.diagnosisRequest.findUnique({ where: { id: u.diagnosisRequestId }, select: { detectedDisease: true } }) : null;
    return { usedAt: u.createdAt.toISOString(), disease: req?.detectedDisease ?? null };
  });
  return use ? { kind: "used", ...use } : { kind: "open" };
}

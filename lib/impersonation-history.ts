import { withTenantContext } from "@/lib/auth-db";

// F-614: the store owner can see every time AgroSphere support opened a support session in their store (when, how long, why). Read under the
// tenant's own RLS context (ImpersonationSession allows the owning tenant to read its rows). The admin's name is not exposed, only that it was support.
export interface TenantImpersonationRow {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  expiresAt: Date;
  reason: string;
}

export async function listTenantImpersonations(tenantId: string, take = 20): Promise<TenantImpersonationRow[]> {
  return withTenantContext(tenantId, (tx) =>
    tx.impersonationSession.findMany({
      where: { tenantId },
      orderBy: { startedAt: "desc" },
      take,
      select: { id: true, startedAt: true, endedAt: true, expiresAt: true, reason: true },
    })
  );
}

export function impersonationDurationLabel(r: Pick<TenantImpersonationRow, "startedAt" | "endedAt" | "expiresAt">, now: Date = new Date()): string {
  const end = r.endedAt ?? (r.expiresAt < now ? r.expiresAt : null);
  if (!end) return "In progress";
  const mins = Math.max(1, Math.round((end.getTime() - r.startedAt.getTime()) / 60_000));
  return `${mins} min`;
}

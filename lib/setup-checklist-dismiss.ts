import { prisma } from "./prisma";

// Module 6.2 — the SINGLE write path for permanently dismissing the setup checklist. Both the
// manual "Skip setup guide" route (app/api/dashboard/setup/dismiss/route.ts) and the automatic
// on-full-completion check (app/(dashboard)/dashboard/page.tsx, app/(dashboard)/dashboard/setup/
// page.tsx) call this SAME function — never two independent write paths that could drift. A
// plain `prisma.tenant.update` (not withTenantContext) is correct here: this is called either
// from a route already guarded to the caller's own tenant, or from a render-time check that
// already resolved resolvedTenantId via the session — Tenant has no RLS policy keyed on
// "updating your own row," and this mirrors how other tenant-mutation routes in this project
// write to Tenant directly (see e.g. Module 5.5's suspend/delete routes).
export async function dismissSetupChecklist(tenantId: string): Promise<void> {
  await prisma.tenant.updateMany({
    where: { id: tenantId, setupChecklistDismissedAt: null },
    data: { setupChecklistDismissedAt: new Date() },
  });
}

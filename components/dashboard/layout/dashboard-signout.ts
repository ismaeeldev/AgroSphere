"use server";

import { redirect } from "next/navigation";
import { cachedAuth as auth, signOut } from "@/lib/auth/tenant-auth";
import { withPlatformContext } from "@/lib/auth-db";
import { writeAuthEvent } from "@/lib/audit/auth-events";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// Single sign-out action for every Dashboard sign-out control (sidebar user card, workspace menu, topbar, mobile drawer).
// Moved verbatim from DashboardTopbar: redirect:false + a relative Next redirect (NextAuth would resolve a relative
// redirectTo against NEXTAUTH_URL, the ROOT domain, and bounce staff off their tenant subdomain). Logging out of an
// impersonation session must still close the audit trail.
export async function dashboardSignOut() {
  const current = await auth();
  const cu = current?.user;
  if (cu?.isImpersonation && cu.impersonationSessionId) {
    const impId = cu.impersonationSessionId;
    await withPlatformContext(async (tx) => {
      const upd = await tx.impersonationSession.updateMany({ where: { id: impId, endedAt: null }, data: { endedAt: new Date() } });
      if (upd.count === 0) return; // already ended (idempotent)
      await tx.auditLog.create({
        data: {
          actorUserId: cu.id,
          actorNameSnapshot: cu.name ?? cu.email ?? "platform-admin",
          tenantId: null,
          action: AUDIT_ACTIONS.IMPERSONATION_END,
          targetType: "Tenant",
          targetId: cu.impersonationTenantId,
          metadata: { impersonationSessionId: impId },
        },
      });
    });
  }
  if (cu?.id && cu.tenantId && !cu.isImpersonation) await writeAuthEvent({ event: "logout", scope: "tenant", tenantId: cu.tenantId, userId: cu.id, name: cu.name ?? cu.email ?? "staff" });
  await signOut({ redirect: false });
  redirect("/dashboard/login");
}

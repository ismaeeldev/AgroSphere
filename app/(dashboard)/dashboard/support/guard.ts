import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { SUPPORT_PATH } from "@/lib/support/handlers";
import { TENANT_TICKET_ROLES, TENANT_TICKET_SUBMIT_ROLES } from "@/lib/support/shared";
import type { Role } from "@prisma/client";

// Module 13.4 - page-level guard: tenant_owner / tenant_admin only; other roles go to /dashboard/403.
export async function requireSupportPage(): Promise<{ tenantId: string; canViewThreads: boolean }> {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute([...TENANT_TICKET_SUBMIT_ROLES] as Role[], tenantId, undefined, undefined, "GET", SUPPORT_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/login");
  }
  const roles: string[] = session.user.roles ?? [];
  return { tenantId, canViewThreads: TENANT_TICKET_ROLES.some((r) => roles.includes(r)) };
}

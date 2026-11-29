import { headers } from "next/headers";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute } from "@/lib/guards";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { CUSTOMER_ROLES } from "./route-guard";

/** Server-component gate for /dashboard/customers/* and /dashboard/settings/support. Returns the tenant id. */
export async function guardCustomersPage(path: string): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(CUSTOMER_ROLES, tenantId, undefined, undefined, "GET", path);
  } catch (err) {
    return redirectForGuardError(err);
  }
  return tenantId;
}

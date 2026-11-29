import { headers } from "next/headers";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute } from "@/lib/guards";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { SUBSCRIBER_ROLES } from "./route-guard";

export async function guardSubscribersPage(path: string): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(SUBSCRIBER_ROLES, tenantId, undefined, undefined, "GET", path);
  } catch (err) {
    return redirectForGuardError(err);
  }
  return tenantId;
}

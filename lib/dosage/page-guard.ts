import { headers } from "next/headers";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute } from "@/lib/guards";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { DOSAGE_ROLES } from "./route-guard";
import { DOSAGE_BASE_PATH } from "./shared";

/** Server-component gate for every /dashboard/dosage-calculator page (wrong role -> /dashboard/403). */
export async function guardDosagePage(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(DOSAGE_ROLES, tenantId, undefined, undefined, "GET", DOSAGE_BASE_PATH);
  } catch (err) {
    return redirectForGuardError(err);
  }
  return tenantId;
}

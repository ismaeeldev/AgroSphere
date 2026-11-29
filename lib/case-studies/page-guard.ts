import { headers } from "next/headers";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute } from "@/lib/guards";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { CASE_STUDY_ROLES } from "./route-guard";
import { CASE_STUDIES_PATH } from "./shared";

/**
 * Server-component gate for every /dashboard/case-studies page: wrong role (product_manager,
 * order_manager, finance_manager) -> /dashboard/403; no session -> login. Returns the tenant id.
 * The API routes re-run the same guard independently.
 */
export async function guardCaseStudiesPage(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(CASE_STUDY_ROLES, tenantId, undefined, undefined, "GET", CASE_STUDIES_PATH);
  } catch (err) {
    return redirectForGuardError(err);
  }
  return tenantId;
}

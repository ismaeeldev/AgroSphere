import type { Role } from "@prisma/client";
import { guardDashboardRoute, GuardError } from "@/lib/guards";

// Module 12.6 - the /dashboard/analytics access decision, kept free of next/headers + redirect() so a
// handler-level test can drive the REAL guard pipeline (role + plan steps) and assert the outcome.
// Business plan only (SRS 3.13.1 / 3.15), tenant_owner / tenant_admin only.
export const ANALYTICS_ROLES: Role[] = ["tenant_owner", "tenant_admin"];
export const ANALYTICS_PATH = "/dashboard/analytics";

export type AnalyticsAccess = "ok" | "plan_required" | "forbidden" | "login";

export async function resolveAnalyticsAccess(tenantId: string): Promise<AnalyticsAccess> {
  try {
    await guardDashboardRoute([...ANALYTICS_ROLES], tenantId, "business", undefined, "GET", ANALYTICS_PATH);
    return "ok";
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "forbidden") return "forbidden";
    if (err.type === "plan_required") return "plan_required";
    return "login";
  }
}

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { DIAGNOSIS_ROLES } from "./dashboard";

/**
 * Where a denied /dashboard/ai/* page request goes (shared by every Module 11 page guard). Wrong role ->
 * /dashboard/403; no session -> login WITH the return URL (login validates it); suspended/deleted tenant ->
 * the neutral page (never login: it bounces signed-in staff straight back = loop); MFA -> its enrolment page.
 */
export function aiPageDenialTarget(err: GuardError, path: string): string {
  switch (err.type) {
    case "forbidden":
      return "/dashboard/403";
    case "tenant_suspended":
    case "tenant_deleted":
      return "/tenant-suspended";
    case "mfa_required":
      return err.redirectTo ?? "/dashboard/account";
    case "unauthenticated":
      return `/dashboard/login?returnTo=${encodeURIComponent(path)}`;
    default:
      return "/dashboard/login";
  }
}

// Server-component twin of guardDiagnosisRoute: wrong role -> /dashboard/403, no session -> login,
// Startup/Standard tenant -> "plan_required" (the page renders the locked preview). Returns the tenantId when OK.
export async function guardDiagnosisPage(path: string): Promise<{ outcome: "ok"; tenantId: string } | { outcome: "plan_required" }> {
  const session = await auth();
  if (!session?.user?.id) redirect(`/dashboard/login?returnTo=${encodeURIComponent(path)}`);
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(DIAGNOSIS_ROLES, tenantId, "business", undefined, "GET", path);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "plan_required") return { outcome: "plan_required" };
    redirect(aiPageDenialTarget(err, path));
  }
  return { outcome: "ok", tenantId };
}

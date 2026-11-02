import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { DIAGNOSIS_ROLES } from "./dashboard";

// Server-component twin of guardDiagnosisRoute: wrong role -> /dashboard/403, no session -> login,
// Startup/Standard tenant -> "plan_required" (the page renders the locked preview). Returns the tenantId when OK.
export async function guardDiagnosisPage(path: string): Promise<{ outcome: "ok"; tenantId: string } | { outcome: "plan_required" }> {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(DIAGNOSIS_ROLES, tenantId, "business", undefined, "GET", path);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "forbidden") redirect("/dashboard/403");
    if (err.type === "plan_required") return { outcome: "plan_required" };
    redirect("/dashboard/login");
  }
  return { outcome: "ok", tenantId };
}

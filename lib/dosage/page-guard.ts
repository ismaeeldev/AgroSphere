import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { DOSAGE_ROLES } from "./route-guard";
import { DOSAGE_BASE_PATH } from "./shared";

/** Server-component gate for every /dashboard/dosage-calculator page (wrong role -> /dashboard/403). */
export async function guardDosagePage(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(DOSAGE_ROLES, tenantId, undefined, undefined, "GET", DOSAGE_BASE_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/login");
  }
  return tenantId;
}

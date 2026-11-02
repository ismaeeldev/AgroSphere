import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { CUSTOMER_ROLES } from "./route-guard";

/** Server-component gate for /dashboard/customers/* and /dashboard/settings/support. Returns the tenant id. */
export async function guardCustomersPage(path: string): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(CUSTOMER_ROLES, tenantId, undefined, undefined, "GET", path);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/login");
  }
  return tenantId;
}

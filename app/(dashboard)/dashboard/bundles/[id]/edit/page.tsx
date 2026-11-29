import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { headers } from "next/headers";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { BUNDLE_ROLES, BUNDLES_PATH } from "@/lib/bundles/route-guard";
import { BundleEditorClient } from "@/components/dashboard/bundles/BundleEditorClient";

export default async function EditBundlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl(`/dashboard/bundles/${id}/edit`));
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(BUNDLE_ROLES, tenantId, "standard", undefined, "GET", BUNDLES_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/bundles");
  }
  return <BundleEditorClient bundleId={id} />;
}

export const metadata = { title: "Edit bundle | AgroSphere" };

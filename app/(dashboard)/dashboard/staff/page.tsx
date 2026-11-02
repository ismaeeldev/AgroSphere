import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { requireRole } from "@/lib/guards/require-role";
import { GuardError } from "@/lib/guards";
import { StaffManagementClient } from "@/components/dashboard/staff/StaffManagementClient";

// Module 6.1 — per-page requireRole RE-CHECK. The layout's own guardDashboardRoute call already
// admits all 6 roles through to the Dashboard shell; THIS page is a stricter subset
// (tenant_owner/tenant_admin only), per this module's spec step 3.
export default async function StaffPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");

  try {
    await requireRole(session, ["tenant_owner", "tenant_admin"]);
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") redirect("/dashboard/403");
    throw err;
  }

  return (
    <StaffManagementClient
      currentUserId={session.user.id}
      isOwner={session.user.roles.includes("tenant_owner")}
    />
  );
}

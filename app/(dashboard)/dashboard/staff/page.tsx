import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { requireRole } from "@/lib/guards/require-role";
import { StaffManagementClient } from "@/components/dashboard/staff/StaffManagementClient";
import { STAFF_SORTS } from "@/lib/staff-roles";
import { listQueryFor, prefetchList, toSearchParams } from "@/lib/dashboard/prefetch-list";

// Module 6.1 — per-page requireRole RE-CHECK. The layout's own guardDashboardRoute call already
// admits all 6 roles through to the Dashboard shell; THIS page is a stricter subset
// (tenant_owner/tenant_admin only), per this module's spec step 3.
export default async function StaffPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();

  try {
    await requireRole(session, ["tenant_owner", "tenant_admin"]);
  } catch (err) {
    await redirectForGuardError(err);
  }

  const rawParams = await searchParams;
  // Server-first first page (same route handler, same caps); the client skips its first fetch when the query matches.
  const initial = await prefetchList("/api/dashboard/staff", listQueryFor(toSearchParams(rawParams), { sorts: STAFF_SORTS }), () => import("@/app/api/dashboard/staff/route"));
  return (
    <StaffManagementClient
      initial={initial}
      currentUserId={session.user.id}
      isOwner={session.user.roles.includes("tenant_owner")}
      autoOpenInvite={rawParams.invite === "1"}
    />
  );
}

export const metadata = { title: "Staff | AgroSphere" };

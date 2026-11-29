import { redirect } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectToLogin } from "@/lib/dashboard-page-redirect";
import { safeDashboardReturnTo } from "@/lib/dashboard-login-redirect";
import { MfaRequiredView } from "@/components/dashboard/account/MfaRequiredView";

// Landing page for the MFA gate (guardErrorTarget "mfa_required"): explains WHY and enrols TOTP in place, then the owner
// signs in again and returnTo (validated: same-origin /dashboard paths only) brings them back to the gated page.
// Non-owners have no MFA requirement, so they are sent on to returnTo/dashboard.
export default async function MfaRequiredPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const sp = await searchParams;
  const session = await auth();
  if (!session?.user?.tenantId) return redirectToLogin();
  const returnTo = safeDashboardReturnTo(sp.returnTo);
  if (!session.user.roles.includes("tenant_owner")) redirect(returnTo ?? "/dashboard");
  return <MfaRequiredView returnTo={returnTo} mfaEnabled={session.user.mfaEnabled ?? false} />;
}

export const metadata = { title: "Two-step verification | AgroSphere" };

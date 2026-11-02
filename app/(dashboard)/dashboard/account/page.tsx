import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { guardProfileRoute, GuardError } from "@/lib/guards";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { MfaEnrollment } from "@/components/shared/MfaEnrollment";
import { AccountProfileForm } from "@/components/dashboard/account/AccountProfileForm";
import { AccountPasswordForm } from "@/components/dashboard/account/AccountPasswordForm";

// Self-service account page, reachable by EVERY role — never guardDashboardRoute with a role
// subset, since every role needs this page regardless of feature permissions. Uses
// guardProfileRoute (Module 3.3's reduced session+tenant-match+email-verified pipeline, no role
// dimension) — the same pipeline /checkout uses.
//
// This page is ALSO one of the only two call sites that would ever receive a real mfa_required
// GuardError (the other being /dashboard/billing) — but neither guardProfileRoute NOR the shell
// layout ever throws it here; this page is itself the ESCAPE HATCH the staff-removal route's own
// mfa_required redirect lands on, per this module's spec step 1/7. It must never redirect to
// itself.
export default async function DashboardAccountPage() {
  const session = await auth();
  if (!session?.user) redirect("/dashboard/login");
  const tenantId = session.user.tenantId;
  if (!tenantId) redirect("/dashboard/login");

  try {
    await guardProfileRoute(tenantId);
  } catch (err) {
    if (err instanceof GuardError) {
      if (err.type === "unauthenticated") redirect("/dashboard/login");
      if (err.type === "tenant_mismatch") redirect("/dashboard/login");
    }
  }

  const isOwner = session.user.roles.includes("tenant_owner");
  const mfaEnabled = session.user.mfaEnabled ?? false;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Account</h1>
        <p className="text-sm text-muted-foreground">Your profile, password, and sign-in security.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Your name as shown across the dashboard.</CardDescription>
        </CardHeader>
        <CardContent>
          <AccountProfileForm initialName={session.user.name ?? ""} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Security</CardTitle>
          <CardDescription>Change your password and manage two-factor authentication.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <AccountPasswordForm />

          <div className="flex flex-col gap-3">
            {isOwner && !mfaEnabled && (
              <div
                role="alert"
                // Module 6.1 UI audit fix: `text-warning-foreground` is pure white (oklch(1 0 0)),
                // meant for text on a SOLID `bg-warning` surface (see ImpersonationBanner.tsx's
                // correct usage of that pairing) — paired with the near-white `bg-warning/10` wash
                // this banner actually uses, the text was nearly invisible (confirmed via live
                // screenshot at both 390px and 1440px). `text-warning` (the solid warning color,
                // not its foreground) is the correct token for a tinted/10 or /20 background, the
                // same pairing every other warning-tinted surface in this app already uses
                // (TenantListClient's Badge, ReactivateControl, the tenant detail page's Badge).
                className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm text-warning"
              >
                MFA is required for the owner account. Enroll now to continue using billing and
                staff-removal features.
              </div>
            )}
            <MfaEnrollment
              alreadyEnrolled={mfaEnabled}
              endpoints={{
                setup: "/api/dashboard/mfa/setup",
                reauth: "/api/dashboard/mfa/reset",
                verify: "/api/dashboard/mfa/verify",
              }}
              redirectTo="/dashboard/account"
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

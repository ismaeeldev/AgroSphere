import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { guardProfileRoute, GuardError } from "@/lib/guards";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { TriangleAlert } from "lucide-react";
import { FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { MfaEnrollment } from "@/components/shared/MfaEnrollment";
import { AccountProfileForm } from "@/components/dashboard/account/AccountProfileForm";
import { AccountPasswordForm } from "@/components/dashboard/account/AccountPasswordForm";
import { SignOutOthersButton } from "@/components/dashboard/account/SignOutOthersButton";
import { DeviceSessionList } from "@/components/dashboard/account/DeviceSessionList";
import { listDeviceSessions } from "@/lib/auth/device-sessions";
import { cookies } from "next/headers";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { hashSessionToken } from "@/lib/auth/session-token";
import { SupportAccessList } from "@/components/dashboard/account/SupportAccessList";
import { listTenantImpersonations } from "@/lib/impersonation-history";
import { getTenantTimezone } from "@/lib/tenant-timezone";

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
  if (!session?.user) return redirectToLogin();
  const tenantId = session.user.tenantId;
  if (!tenantId) return redirectToLogin();

  try {
    await guardProfileRoute(tenantId);
  } catch (err) {
    if (err instanceof GuardError) {
      if (err.type === "unauthenticated" || err.type === "tenant_mismatch") return redirectForGuardError(err);
    }
  }

  const isOwner = session.user.roles.includes("tenant_owner");
  const mfaEnabled = session.user.mfaEnabled ?? false;
  // F-614: only the store owner sees when AgroSphere support opened a session in the store.
  const supportSessions = isOwner && !session.user.isImpersonation ? await listTenantImpersonations(tenantId).catch(() => null) : null;
  const timezone = await getTenantTimezone(tenantId).catch(() => "UTC");
  const cookieToken = (await cookies()).get(tenantSessionCookie.name)?.value;
  const deviceSessions = session.user.isImpersonation || !session.user.id ? [] : await listDeviceSessions(tenantId, session.user.id, cookieToken ? hashSessionToken(cookieToken) : null).catch(() => []);

  return (
    <div className="flex min-w-0 max-w-3xl flex-col gap-6">
      <PageHeader title="Account" description="Your profile, password, and sign-in security." className="pb-0" />
      <FormSectionCard id="account-profile" title="Profile" description="Your name as shown across the dashboard.">
        <AccountProfileForm initialName={session.user.name ?? ""} />
      </FormSectionCard>

      <FormSectionCard id="account-password" title="Password" description="Changing it signs you out everywhere so you can sign in again with the new one.">
        <AccountPasswordForm />
      </FormSectionCard>

      <FormSectionCard id="account-devices" title="Signed-in devices" description="Sign out every other browser or device that is signed in to your account.">
        <div className="flex flex-col gap-4">
          <DeviceSessionList rows={deviceSessions} timezone={timezone} />
          <SignOutOthersButton />
        </div>
      </FormSectionCard>

      {supportSessions && (
        <FormSectionCard id="account-support-access" title="Support access" description="Every time AgroSphere support opened a session in your store. You are also emailed when it starts.">
          <SupportAccessList rows={supportSessions} timezone={timezone} />
        </FormSectionCard>
      )}

      <FormSectionCard id="account-mfa" title="Two-factor authentication" description="A second step at sign-in keeps your account safe if your password leaks.">
          <div className="flex flex-col gap-3">
            {isOwner && !mfaEnabled && (
              <div
                role="alert"
                // Module 6.1 UI audit fix: `text-warning-foreground` is pure white (oklch(1 0 0)),
                // meant for text on a SOLID `bg-warning` surface (see ImpersonationBanner.tsx's
                // correct usage of that pairing) — paired with the near-white `bg-warning/10` wash
                // this banner actually uses, the text was nearly invisible (confirmed via live
                // screenshot at both 390px and 1440px). `text-warning-ink` (the solid warning color,
                // not its foreground) is the correct token for a tinted/10 or /20 background, the
                // same pairing every other warning-tinted surface in this app already uses
                // (TenantListClient's Badge, ReactivateControl, the tenant detail page's Badge).
                className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-foreground"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-hidden="true" />
                <span>MFA is required for the owner account. Enroll now to continue using billing and
                staff-removal features.</span>
              </div>
            )}
            <MfaEnrollment
              alreadyEnrolled={mfaEnabled}
              endpoints={{
                setup: "/api/dashboard/mfa/setup",
                reauth: "/api/dashboard/mfa/reset",
                verify: "/api/dashboard/mfa/verify",
                recoveryCodes: "/api/dashboard/mfa/recovery-codes",
              }}
              redirectTo="/dashboard/login?notice=mfa_updated"
              requireTotpForReset
              signedOutRedirect="/dashboard/login?notice=mfa_reset"
              autoStart={false}
            />
          </div>
      </FormSectionCard>
    </div>
  );
}

export const metadata = { title: "My account | AgroSphere" };

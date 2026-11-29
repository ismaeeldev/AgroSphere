import Link from "next/link";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { MfaEnrollment } from "@/components/shared/MfaEnrollment";
import { postEnrolmentLoginUrl } from "@/lib/dashboard-login-redirect";

/** Why the owner was redirected, plus the real enrolment flow. returnTo must already be validated (safeDashboardReturnTo).
 *  One card, one heading: the "why" lives in the page description; the enrolment supplies its own steps. */
export function MfaRequiredView({ returnTo, mfaEnabled, areaLabel = "Billing" }: { returnTo: string | null; mfaEnabled: boolean; areaLabel?: string }) {
  const area = areaLabel.toLowerCase();
  return (
    <div className="mx-auto flex min-w-0 max-w-2xl flex-col gap-6">
      <PageHeader
        title={mfaEnabled ? "Two-step verification" : "Two-step verification needed"}
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Two-step verification" }]}
        description={mfaEnabled ? `Two-step verification is on. Sign in again to open ${area}.` : `${areaLabel} controls payments and your subscription, so the store owner account must be protected with an authenticator app. It takes about a minute; afterwards you sign in once more and come straight back to ${area}.`}
        className="pb-0"
      />
      <Card>
        <CardContent className="flex flex-col gap-4">
          <MfaEnrollment
            alreadyEnrolled={mfaEnabled}
            endpoints={{ setup: "/api/dashboard/mfa/setup", reauth: "/api/dashboard/mfa/reset", verify: "/api/dashboard/mfa/verify", recoveryCodes: "/api/dashboard/mfa/recovery-codes" }}
            redirectTo={postEnrolmentLoginUrl(returnTo)}
            requireTotpForReset
            signedOutRedirect="/dashboard/login?notice=mfa_reset"
            autoStart={false}
          />
          <Link href="/dashboard/account" className="inline-flex min-h-11 items-center self-start rounded-sm text-sm font-medium text-primary-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Manage security on your Account page
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { auth as platformAuth } from "@/lib/auth/platform-auth";
import { redirect } from "next/navigation";
import { safePlatformReturnTo } from "@/lib/post-login-redirect";
import { ConsoleShell } from "@/components/auth/ConsoleShell";
import { MfaEnrollment } from "@/components/shared/MfaEnrollment";

// Server Component shell: reads the CURRENT, fresh session.user.mfaEnabled to decide which
// client-side state the page opens in. Deliberately a fresh server read on every visit (not
// cached) — this is exactly what prevents a stale "not enrolled" render from re-triggering
// first-time enrollment UI (and silently generating a brand-new secret) for a user who enrolled
// in a previous request.
//
// Module 6.1 refactor: this page consumes the shared components/shared/MfaEnrollment.tsx + lib/mfa.ts. The already-enrolled-revisit
// branch and the 10/15min rate limit (both originally hard-won fixes on THIS page) are preserved verbatim inside the shared component/lib.
// The platform layout renders this path without the console chrome; ConsoleShell supplies the focused control-centre frame instead.
export const metadata = { title: "Two-factor authentication" };

export default async function MfaSetupPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const returnTo = safePlatformReturnTo((await searchParams).returnTo);
  const session = await platformAuth();
  if (!session?.user) redirect("/super-admin/login");
  const enrolled = session.user.mfaEnabled ?? false;

  return (
    <ConsoleShell>
      <MfaEnrollment
        variant="console"
        alreadyEnrolled={enrolled}
        requireTotpForReset
        endpoints={{
          setup: "/api/platform/mfa/setup",
          reauth: "/api/platform/mfa/reset",
          verify: "/api/platform/mfa/verify",
          recoveryCodes: "/api/platform/mfa/recovery-codes",
        }}
        redirectTo={returnTo ?? "/super-admin"}
      />
      {enrolled && (
        <Link href="/super-admin" className="auth-link auth-link--muted mt-4">
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to the console
        </Link>
      )}
    </ConsoleShell>
  );
}

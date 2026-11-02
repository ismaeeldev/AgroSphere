import { auth as platformAuth } from "@/lib/auth/platform-auth";
import { redirect } from "next/navigation";
import { MfaEnrollment } from "@/components/shared/MfaEnrollment";

// Server Component shell: reads the CURRENT, fresh session.user.mfaEnabled to decide which
// client-side state the page opens in. Deliberately a fresh server read on every visit (not
// cached) — this is exactly what prevents a stale "not enrolled" render from re-triggering
// first-time enrollment UI (and silently generating a brand-new secret) for a user who enrolled
// in a previous request.
//
// Module 6.1 refactor: this page previously used the inline-only components/platform/mfa/
// MfaSetupClient.tsx. It now consumes the shared components/shared/MfaEnrollment.tsx + lib/mfa.ts
// extracted by Module 6.1 — the already-enrolled-revisit branch and the 10/15min rate limit (both
// originally hard-won fixes on THIS page) are preserved verbatim inside the shared component/lib,
// re-verified per Module 6.1's Master Testing Prompt items 11/13. See docs/PROJECT-STATE.md.
export default async function MfaSetupPage() {
  const session = await platformAuth();
  if (!session?.user) redirect("/super-admin/login");

  return (
    <div className="mx-auto max-w-xl py-6 sm:py-10">
      <div className="mb-6 space-y-1.5 text-center">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-3 py-1 text-xs font-semibold text-emerald-800 shadow-xs">
          <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Hardware & App Security
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl font-[family-name:var(--font-heading)]">
          Two-Factor Authentication
        </h1>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          Protect your platform owner credentials with mandatory TOTP verification before accessing tenant stores and platform controls.
        </p>
      </div>

      <div className="relative rounded-2xl border border-slate-200/90 bg-white/95 p-1 shadow-xl shadow-slate-200/50 backdrop-blur-sm sm:p-2">
        <MfaEnrollment
          alreadyEnrolled={session.user.mfaEnabled ?? false}
          endpoints={{
            setup: "/api/platform/mfa/setup",
            reauth: "/api/platform/mfa/reset",
            verify: "/api/platform/mfa/verify",
          }}
          redirectTo="/super-admin"
        />
      </div>

      <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-400">
        <span className="inline-block size-1 rounded-full bg-slate-300" />
        <span>AgroSphere Platform Security · RFC 6238 TOTP Standard</span>
        <span className="inline-block size-1 rounded-full bg-slate-300" />
      </div>
    </div>
  );
}

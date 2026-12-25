import Link from "next/link";
import { cookies } from "next/headers";
import { LinkIcon } from "lucide-react";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { AccountPageShell } from "@/components/storefront/edit/AccountPageShell";
import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";
import { ResetPasswordForm } from "@/components/shared/ResetPasswordForm";
import { DASH_THEME_COOKIE } from "@/lib/dashboard/theme-pref";

// Landing page of the emailed set/reset-password link for a tenant's owner, staff and customers. Public: the single-use token in the
// URL is the only authority. The token itself is validated by the confirm endpoint on submit, never echoed back.
export const dynamic = "force-dynamic";
export const metadata = { title: "Set your password", robots: { index: false, follow: false } };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  // The emailed link carries no origin, so a visitor who has a saved dashboard colour scheme (staff / owner) gets that scheme; customers stay light.
  const staffTheme = (await cookies()).has(DASH_THEME_COOKIE);
  const valid = typeof token === "string" && /^[0-9a-f]{64}$/.test(token);
  return (
    <AccountPageShell pageKey="reset-password" regionId="reset-form" regionLabel="New password form">
      <DashboardAuthShell variant="account" embedded injectTheme={false} staffTheme={staffTheme} sub="Account help">
        {valid ? (
          <ResetPasswordForm
            token={token}
            endpoint="/api/auth/reset-password/confirm"
            minLength={8}
            heading={{
              eyebrow: "New password",
              title: "Set your password",
              description:
                "Choose a password for your account. If you were invited to run a store, this is your first password; once it is saved, sign in to your dashboard with the email the invite was sent to. The link works once and expires 1 hour after it was sent.",
            }}
            signInLinks={[
              { href: "/dashboard/login", label: "Continue to dashboard sign-in" },
              { href: "/login", label: "Sign in to the store" },
            ]}
          />
        ) : (
          <div role="alert" className="au-rise flex flex-col">
            <StateBadge tone="warning">
              <LinkIcon className="size-6" strokeWidth={1.5} aria-hidden="true" />
            </StateBadge>
            <div className="mt-5">
              <AuthHeader title="This link is invalid or has expired" description="Reset links work once and expire after an hour. Request a new one below and we will email it to you. Store staff can ask their administrator for a new link." />
            </div>
            <Link href="/forgot-password" className="auth-btn mt-7">
              Request a new link
            </Link>
            <Link href="/" className="auth-link auth-link--muted mt-3 self-center">
              Back to the store
            </Link>
          </div>
        )}
      </DashboardAuthShell>
    </AccountPageShell>
  );
}

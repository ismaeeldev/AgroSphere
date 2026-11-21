import Link from "next/link";
import { LinkIcon } from "lucide-react";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { ConsoleShell } from "@/components/auth/ConsoleShell";
import { ResetPasswordForm } from "@/components/shared/ResetPasswordForm";

// Public (the platform layout exempts this path from the session guard): authorised only by the single-use emailed token.
export const dynamic = "force-dynamic";
export const metadata = { title: "Reset platform password", robots: { index: false, follow: false } };

export default async function PlatformResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const valid = typeof token === "string" && /^[0-9a-f]{64}$/.test(token);
  return (
    <ConsoleShell readout={false}>
      {valid ? (
        <ResetPasswordForm
          token={token}
          endpoint="/api/platform-auth/reset-password/confirm"
          minLength={12}
          heading={{ eyebrow: "Platform security", title: "Reset your platform password", description: "Choose a new password. The link works once; every older session is signed out and your authenticator code is still required at sign-in." }}
          signInLinks={[{ href: "/super-admin/login", label: "Sign in" }]}
        />
      ) : (
        <div role="alert" className="au-rise flex flex-col">
          <StateBadge tone="danger">
            <LinkIcon className="size-6" strokeWidth={1.5} aria-hidden="true" />
          </StateBadge>
          <div className="mt-5">
            <AuthHeader title="This reset link is invalid or has expired" description="Reset links work once and expire after an hour. Ask a Platform Owner to send a new one." />
          </div>
          <Link href="/super-admin/login" className="auth-btn mt-7">
            Back to sign in
          </Link>
        </div>
      )}
    </ConsoleShell>
  );
}

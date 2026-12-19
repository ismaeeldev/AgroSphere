import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";
import { AccountPageShell } from "@/components/storefront/edit/AccountPageShell";
import { ForgotPasswordForm } from "@/components/storefront/auth/ForgotPasswordForm";

// Public. Requests an emailed single-use reset link (landing: /reset-password?token=...) for THIS store's account.
export const metadata = { title: "Forgot password", robots: { index: false, follow: false } };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  // Staff arrive from the dashboard sign-in (?from=dashboard): same tenant-scoped reset flow, but "Back to sign in" returns to the dashboard.
  const fromDashboard = (await searchParams).from === "dashboard";
  const signInHref = fromDashboard ? "/dashboard/login" : "/login";
  return (
    <AccountPageShell pageKey="forgot-password" regionId="forgot-form" regionLabel="Password reset request form" skip={fromDashboard}>
      <DashboardAuthShell variant="account" embedded injectTheme={false} staffTheme={fromDashboard} sub={fromDashboard ? "Staff sign-in" : "Account help"}>
        <ForgotPasswordForm signInHref={signInHref} />
      </DashboardAuthShell>
    </AccountPageShell>
  );
}

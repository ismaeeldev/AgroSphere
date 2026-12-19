import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";
import { AccountPageShell } from "@/components/storefront/edit/AccountPageShell";

// SF-A: account entry pages are never indexed.
export const metadata = { robots: { index: false, follow: false } };

// Server layout: frames the customer sign-up in the shared split-screen auth shell (docs/AUTH-DESIGN-SYSTEM.md).
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AccountPageShell pageKey="signup" regionId="signup-form" regionLabel="Sign-up form">
      <DashboardAuthShell variant="customer-signup" embedded injectTheme={false} sub="Create your account">
        {children}
      </DashboardAuthShell>
    </AccountPageShell>
  );
}

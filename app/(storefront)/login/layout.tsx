import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";
import { AccountPageShell } from "@/components/storefront/edit/AccountPageShell";

// SF-A: account entry pages are never indexed.
export const metadata = { robots: { index: false, follow: false } };

// Server layout: frames the customer sign-in in the shared split-screen auth shell (docs/AUTH-DESIGN-SYSTEM.md).
// The storefront layout already injects the tenant theme and provides <main>, hence embedded + injectTheme=false.
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AccountPageShell pageKey="login" regionId="login-form" regionLabel="Sign-in form">
      <DashboardAuthShell variant="customer" embedded injectTheme={false} sub="Customer account">
        {children}
      </DashboardAuthShell>
    </AccountPageShell>
  );
}

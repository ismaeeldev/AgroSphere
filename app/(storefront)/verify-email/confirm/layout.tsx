import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";
import { AccountPageShell } from "@/components/storefront/edit/AccountPageShell";

// Frames the email-verification landing in the shared split-screen auth shell (docs/AUTH-DESIGN-SYSTEM.md).
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AccountPageShell pageKey="verify-email" regionId="verify-core" regionLabel="Verification token handling">
      <DashboardAuthShell variant="customer" embedded injectTheme={false} sub="Customer account">
        {children}
      </DashboardAuthShell>
    </AccountPageShell>
  );
}

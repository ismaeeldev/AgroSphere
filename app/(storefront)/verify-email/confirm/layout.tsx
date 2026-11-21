import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";

// Frames the email-verification landing in the shared split-screen auth shell (docs/AUTH-DESIGN-SYSTEM.md).
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <DashboardAuthShell variant="customer" embedded injectTheme={false} sub="Customer account">
      {children}
    </DashboardAuthShell>
  );
}

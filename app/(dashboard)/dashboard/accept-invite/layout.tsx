import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";

export const metadata = { title: "Accept invite | AgroSphere" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <DashboardAuthShell variant="invite" sub="Team invitation" staffTheme>
      {children}
    </DashboardAuthShell>
  );
}

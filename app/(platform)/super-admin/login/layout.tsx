import { ConsoleShell } from "@/components/auth/ConsoleShell";

export const metadata = { title: "Sign in | Super Admin" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ConsoleShell>{children}</ConsoleShell>;
}

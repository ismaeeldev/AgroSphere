import Link from "next/link";
import { ArrowLeft, ShieldX } from "lucide-react";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";

// Mirrors Module 5.1's /super-admin/403 in purpose; framed in the same tenant split-screen as the sign-in so a denied
// staff member still sees their store's brand.
export default function DashboardForbiddenPage() {
  return (
    <DashboardAuthShell variant="signin" sub="Access denied" staffTheme>
      <div className="au-rise flex flex-col">
        <StateBadge tone="danger">
          <ShieldX className="size-6" strokeWidth={1.5} aria-hidden="true" />
        </StateBadge>
        <div className="mt-5">
          <AuthHeader title="You don't have permission to view this page." description="This area is restricted. If you believe this is a mistake, contact your tenant owner or admin." />
        </div>
        <Link href="/dashboard" className="auth-btn mt-7">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to dashboard
        </Link>
        {/* A removed staff member (no staff role left) gets 403 on /dashboard itself, so "Back to
            dashboard" alone would loop them here — give them a way out (6.1 final audit). */}
        <Link href="/dashboard/login" className="auth-link auth-link--muted mt-3 self-center">
          Sign in with a different account
        </Link>
      </div>
    </DashboardAuthShell>
  );
}

export const metadata = { title: "Access denied | AgroSphere" };

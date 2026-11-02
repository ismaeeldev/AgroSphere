import Link from "next/link";
import { ShieldX } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";

// Mirrors Module 5.1's /super-admin/403 exactly, per this module's spec.
export default function DashboardForbiddenPage() {
  return (
    <div className="page-rise flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-muted/40 px-4">
      <EmptyState
        icon={ShieldX}
        title="You don't have permission to view this page."
        description="This area is restricted. If you believe this is a mistake, contact your tenant owner or admin."
      />
      <div className="flex flex-wrap items-center justify-center gap-4">
        <Link
          href="/dashboard"
          className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          ← Back to dashboard
        </Link>
        {/* A removed staff member (no staff role left) gets 403 on /dashboard itself, so "Back to
            dashboard" alone would loop them here — give them a way out (6.1 final audit). */}
        <Link
          href="/dashboard/login"
          className="rounded-sm text-sm text-muted-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Sign in with a different account
        </Link>
      </div>
    </div>
  );
}

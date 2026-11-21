import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { ConsoleShell } from "@/components/auth/ConsoleShell";

// Reached when a signed-in platform account is allowed into the console but not into this page (e.g. platform_staff opening an
// owner-only page). Factual: no claims we do not make (the old copy said "incident logged" and linked a placeholder mailbox).
export default function SuperAdminForbiddenPage() {
  return (
    <ConsoleShell readout={false}>
      <div className="au-rise flex flex-col">
        <StateBadge tone="danger">
          <ShieldAlert className="size-6" strokeWidth={1.5} aria-hidden="true" />
        </StateBadge>
        <p className="auth-mono mt-5">Error 403 · Access denied</p>
        <AuthHeader title="You don't have permission to view this page" description="This area is restricted to the Platform Owner. Your account can use Tenants, Analytics, Support, Moderation and Observability. If you need access, ask a Platform Owner." />
        <Link href="/super-admin" className="auth-btn mt-7">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to the console
        </Link>
      </div>
    </ConsoleShell>
  );
}

export const metadata = { title: "Access denied | Super Admin" };

import { Construction } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";

// Rendered via middleware.ts's rewrite for a suspended tenant's non-exempt path (SRS 5.1.1 step
// 6 / SRS 2.2.3). Deliberately applies NO tenant branding/theme — a suspended tenant's own
// custom colors/logo are never rendered here, since surfacing a suspended tenant's branding on
// an error page could look like the TENANT chose to go offline, when suspension is a
// platform-level action. Plain bg-background, same minimal-chrome treatment as the 404 page.
export default function TenantSuspendedPage() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 shadow-sm">
        <EmptyState
          icon={Construction}
          title="Temporarily unavailable"
          description="This store is currently undergoing maintenance. Please check back soon."
        />
      </div>
    </div>
  );
}

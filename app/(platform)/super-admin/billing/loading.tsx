import { BillingOverviewSkeleton } from "@/components/platform/billing/BillingOverviewView";
import { PageHeaderSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the page: header, Stripe status strip, overview, usage section.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="flex max-w-7xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <div className="h-14 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-hidden="true" />
      <BillingOverviewSkeleton />
      <div className="h-24 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" aria-hidden="true" />
    </div>
  );
}

import { Skeleton } from "@/components/ui/skeleton";
import { BannerSkeleton } from "@/components/storefront/layout/BannerSkeleton";

// Mirrors the idle /diagnose layout (PageBanner + upload zone) so the real page lands without layout shift.
export default function DiagnoseLoading() {
  return (
    <div className="min-h-svh pb-24 pt-28 pb-chatbot-safe" role="status" aria-busy="true" aria-label="Loading diagnosis page">
      <BannerSkeleton />
      <div className="mx-auto w-full max-w-3xl px-4">
        <Skeleton className="mb-7 h-[22rem] w-full rounded-3xl motion-reduce:animate-none" />
      </div>
    </div>
  );
}

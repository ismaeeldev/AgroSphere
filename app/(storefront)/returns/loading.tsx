import { Container } from "@/components/shared/Container";
import { CardSkeleton } from "@/components/shared/LoadingSkeleton";
import { BannerSkeleton } from "@/components/storefront/layout/BannerSkeleton";

// Mirrors the policy page (pt-28 pb-20 under the fixed navbar): PageBanner, then stacked policy cards in a max-w-3xl column.
export default function ReturnsLoading() {
  return (
    <div className="min-h-svh pb-20 pt-28 animate-in fade-in-50 duration-200 motion-reduce:animate-none" role="status" aria-busy="true" aria-label="Loading shipping and returns">
      <BannerSkeleton />
      <Container>
        <div className="mx-auto max-w-3xl space-y-6" aria-hidden="true">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </Container>
    </div>
  );
}

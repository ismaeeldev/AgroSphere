import { Container } from "@/components/shared/Container";
import { CardSkeleton } from "@/components/shared/LoadingSkeleton";
import { BannerSkeleton } from "@/components/storefront/layout/BannerSkeleton";

// Mirrors the profile page (pt-28 pb-20 under the fixed navbar): PageBanner, then the three sections
// (Account, Orders, Wishlist) in the same full-width space-y-6 / md:space-y-8 column.
export default function ProfileLoading() {
  return (
    <div className="min-h-svh pb-20 pt-28 animate-in fade-in-50 duration-200 motion-reduce:animate-none" role="status" aria-busy="true" aria-label="Loading your profile">
      <BannerSkeleton />
      <Container>
        <div className="space-y-6 md:space-y-8" aria-hidden="true">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </Container>
    </div>
  );
}

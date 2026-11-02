import { Heart } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";

// Known, accepted gap (Module 7.3 wishlist has no server persistence): ALWAYS the empty state until
// SRS 3.14.5's module adds persistence.
export function WishlistSection() {
  return (
    <section aria-labelledby="wishlist-heading" className="space-y-3">
      <h2 id="wishlist-heading" className="text-xl font-semibold tracking-tight">Wishlist</h2>
      <div className="rounded-lg border bg-card">
        <EmptyState icon={Heart} title="Your wishlist is empty" description="Items you save will appear here." />
      </div>
    </section>
  );
}

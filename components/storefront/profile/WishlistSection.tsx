import { Heart } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { listWishlist } from "@/lib/wishlist";
import { WishlistGrid } from "./WishlistGrid";

// Module 12.5 closes 10.5's documented "always empty" gap: real server-persisted wishlist (first page
// server-rendered, the rest via cursor "Load more").
export async function WishlistSection({ tenantId, customerId }: { tenantId: string; customerId: string }) {
  let initial;
  try {
    initial = await listWishlist(tenantId, customerId);
  } catch {
    return (
      <section aria-labelledby="wishlist-heading" className="space-y-3">
        <h2 id="wishlist-heading" className="text-xl font-semibold tracking-tight">Wishlist</h2>
        <p role="alert" className="text-sm text-destructive">Couldn&apos;t load your wishlist - refresh to try again.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="wishlist-heading" className="space-y-3">
      <h2 id="wishlist-heading" className="text-xl font-semibold tracking-tight">Wishlist</h2>
      {initial.items.length === 0 ? (
        <div className="rounded-lg border bg-card">
          <EmptyState icon={Heart} title="Your wishlist is empty" description="Items you save will appear here." />
        </div>
      ) : (
        <WishlistGrid initial={initial} />
      )}
    </section>
  );
}

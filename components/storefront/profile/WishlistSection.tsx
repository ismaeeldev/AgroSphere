import { listWishlist } from "@/lib/wishlist";
import { WishlistGrid } from "./WishlistGrid";

// Module 12.5 closes 10.5's documented "always empty" gap: real server-persisted wishlist (first page
// server-rendered, the rest via cursor "Load more"). The grid owns the empty state too, so its Refresh button
// can pull in hearts tapped elsewhere even when the list was empty on first load.
export async function WishlistSection({ tenantId, customerId }: { tenantId: string; customerId: string }) {
  let initial;
  try {
    initial = await listWishlist(tenantId, customerId);
  } catch {
    return (
      <section id="wishlist" aria-labelledby="wishlist-heading" className="scroll-mt-28 space-y-3">
        <h2 id="wishlist-heading" className="text-xl font-semibold tracking-tight">Wishlist</h2>
        <p role="alert" className="text-sm text-destructive">Couldn&apos;t load your wishlist. Reload the page to try again.</p>
      </section>
    );
  }
  return (
    <section id="wishlist" aria-labelledby="wishlist-heading" className="scroll-mt-28 space-y-3">
      <h2 id="wishlist-heading" className="text-xl font-semibold tracking-tight">Wishlist</h2>
      <WishlistGrid initial={initial} />
    </section>
  );
}

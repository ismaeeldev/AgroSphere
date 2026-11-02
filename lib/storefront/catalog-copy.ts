// Module 7.3 — user-facing strings shared by the server (lib/storefront/product-actions.ts) and the
// client components (components/storefront/catalog/*). Dependency-free so client bundles can import it.

/** Shown on a Startup-tier store, client-side on click AND returned by the server-side gate. */
export const BACK_IN_STOCK_UPGRADE_MESSAGE = "This feature is available on stores with a Standard plan or higher";
/** SRS 3.14.8 opt-in confirmation toast. */
export const BACK_IN_STOCK_CONFIRMATION = "We'll email you when this is back in stock";
/** SRS 5.24.3 wishlist toast (info, brief, low-emphasis). */
export const WISHLIST_SAVED = "Saved to wishlist";
export const WISHLIST_REMOVED = "Removed from wishlist";

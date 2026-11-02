// SRS 4.3.3 — the cart's "smart tags" (role / strength / coverage derived from category). Moved
// VERBATIM out of the original client-only context/CartContext.tsx (Module 7.4 changes where cart
// data lives, not how it is tagged), so the server-side cart read (lib/cart/cart.ts) and any
// client code derive tags from exactly one implementation. Same Module-7.3 rule as the old
// addProductToCart path: a product's own `roleTag` (if set) overrides the category-derived role.

export type CartRole = "pest" | "fungal" | "growth" | "weed" | "unknown";
export type CartStrength = "high" | "medium" | "low";

export type SmartTags = { role: CartRole; strength: CartStrength; coverage: string[] };

export function deriveTagsFromCategory(category: string): SmartTags {
  switch (category) {
    case "Insecticides":
      return { role: "pest", strength: "high", coverage: ["aphids", "whiteflies", "mites"] };
    case "Fungicides":
      return { role: "fungal", strength: "high", coverage: ["mildew", "rust", "root rot"] };
    case "Fertilizers":
    case "Organic Crop Care":
      return { role: "growth", strength: "medium", coverage: ["root health", "canopy"] };
    case "Herbicides":
      return { role: "weed", strength: "high", coverage: ["broadleaf weeds"] };
    default:
      return { role: "unknown", strength: "medium", coverage: [] };
  }
}

export function deriveSmartTags(category: string, roleTag: CartRole | null | undefined): SmartTags {
  const tags = deriveTagsFromCategory(category);
  return { ...tags, role: roleTag ?? tags.role };
}

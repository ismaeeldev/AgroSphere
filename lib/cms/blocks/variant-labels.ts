// 17.12: human labels for the registry's variant ids, so the editor never shows raw ids ("cols-3"). Pure and client-safe.
// Keyed by block type, then variant id. variantLabel() falls back to a readable form of the id for unknown variants.
export const VARIANT_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "rich-text": { default: "Full width", narrow: "Narrow column" },
  "image-text": { "image-right": "Image on the right", "image-left": "Image on the left" },
  banner: { centered: "Centered", split: "Text left, buttons right" },
  gallery: { "cols-3": "3 columns", "cols-2": "2 columns", "cols-4": "4 columns" },
  faq: { default: "Full width", narrow: "Narrow column" },
  "feature-cards": { "cols-3": "3 cards per row", "cols-2": "2 cards per row" },
  quotes: { cards: "Cards", stacked: "Stacked" },
  video: { default: "Full width", narrow: "Narrow" },
  "product-highlights": { default: "Standard" },
  "contact-info": { default: "Plain", card: "In a card" },
  divider: { line: "Line", dots: "Dots", space: "Empty space" },
};

export function variantLabel(blockType: string, variant: string): string {
  const known = VARIANT_LABELS[blockType]?.[variant];
  if (known) return known;
  const s = variant.replace(/[-_]+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : variant;
}

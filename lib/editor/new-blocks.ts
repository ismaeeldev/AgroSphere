// Editor-side "New" markers for the block library (kept next to the registry, never inside it: the registry belongs to the CMS module).
// To mark a block as new, add its type here; to retire the badge, remove it. The test fr-m17-editor-block-icons checks every entry exists in the registry.
export const NEW_BLOCK_TYPES: ReadonlySet<string> = new Set(["gallery", "faq", "feature-cards", "quotes", "video", "product-highlights", "contact-info", "divider"]);
export const isNewBlock = (type: string): boolean => NEW_BLOCK_TYPES.has(type);

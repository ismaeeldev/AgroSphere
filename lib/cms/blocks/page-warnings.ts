// 17.12 / 17.16 performance hints: page-level advisories about the new blocks. Pure. Warnings never block saving.
export type PageBlockWarning = { code: "too_many_videos" | "gallery_few_images" | "faq_few_items" | "feature_cards_few_items"; message: string };
export const MAX_VIDEOS_PER_PAGE_HINT = 2;

export function computePageBlockWarnings(blocks: readonly { type: string; isVisible?: boolean; body?: string | null }[]): PageBlockWarning[] {
  const out: PageBlockWarning[] = [];
  const videos = blocks.filter((b) => b.type === "video" && b.isVisible !== false).length;
  if (videos > MAX_VIDEOS_PER_PAGE_HINT) out.push({ code: "too_many_videos", message: `This page has ${videos} videos. More than ${MAX_VIDEOS_PER_PAGE_HINT} can make it slow to load, especially on phones.` });
  for (const b of blocks) {
    if (b.isVisible === false || !b.body) continue;
    try {
      const o = JSON.parse(b.body) as Record<string, unknown>;
      const n = (k: string) => (Array.isArray(o[k]) ? (o[k] as unknown[]).length : 0);
      if (b.type === "gallery" && n("images") < 3) out.push({ code: "gallery_few_images", message: "A gallery works best with at least 3 images." });
      if (b.type === "feature-cards" && n("items") < 3) out.push({ code: "feature_cards_few_items", message: "Feature cards work best with at least 3 cards." });
      if (b.type === "faq" && n("items") < 3) out.push({ code: "faq_few_items", message: "A question list works best with at least 3 questions." });
    } catch { /* malformed body: nothing to say here */ }
  }
  return out;
}

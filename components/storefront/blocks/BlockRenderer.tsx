import type { ComponentType } from "react";
import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import { buildBlockEdit } from "@/lib/cms/blocks/block-edit";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import type { PageKey } from "@/lib/cms/shared";
import type { BlockRow } from "./block-data";
import { RichTextBlock } from "./RichTextBlock";
import { ImageTextBlock } from "./ImageTextBlock";
import { BannerBlock } from "./BannerBlock";
import { GalleryBlock } from "./GalleryBlock";
import { FaqBlock } from "./FaqBlock";
import { FeatureCardsBlock } from "./FeatureCardsBlock";
import { QuotesBlock } from "./QuotesBlock";
import { VideoBlock } from "./VideoBlock";
import { ProductHighlightsBlock } from "./ProductHighlightsBlock";
import { ContactInfoBlock } from "./ContactInfoBlock";
import { DividerBlock } from "./DividerBlock";

type Comp = ComponentType<{ row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }>;
// render id (registry `render`) -> component. Own-property lookup only.
const COMPONENTS: Record<string, Comp> = { "rich-text": RichTextBlock, "image-text": ImageTextBlock, banner: BannerBlock,
  gallery: GalleryBlock, faq: FaqBlock, "feature-cards": FeatureCardsBlock, quotes: QuotesBlock, video: VideoBlock, "product-highlights": ProductHighlightsBlock as unknown as Comp, "contact-info": ContactInfoBlock, divider: DividerBlock,
};

/**
 * 17.12: the generic renderer for NON-core blocks of a slot. Pages pass the already-loaded rows (no queries here: O(blocks)). Unknown types, core types, types not
 * allowed on this page, malformed keys and hidden rows render nothing. Visitor output is exactly the blocks (edit mode adds data-cms-* wrappers only).
 */
export function BlockRenderer({ blocks, pageKey, tenantId, editMode = false, headingLevel = 2 }: { blocks: readonly BlockRow[]; pageKey: PageKey; tenantId?: string; editMode?: boolean; headingLevel?: 2 | 3 }) {
  return (
    <>
      {blocks.map((row) => {
        const def = row.blockType ? getBlockDefinition(row.blockType) : undefined;
        if (!def || def.core || row.isVisible === false || !def.allowedPages.includes(pageKey) || !row.sectionKey.startsWith(`${def.type}-`)) return null;
        const Comp = def.render && Object.hasOwn(COMPONENTS, def.render) ? COMPONENTS[def.render] : undefined;
        if (!Comp) return null;
        let edit: SectionEdit | undefined;
        if (editMode) {
          try {
            edit = buildBlockEdit(pageKey, row.sectionKey, def.type);
          } catch {
            return null;
          }
        }
        return <Comp key={row.sectionKey} row={row} edit={edit} tenantId={tenantId} headingLevel={headingLevel} />;
      })}
    </>
  );
}

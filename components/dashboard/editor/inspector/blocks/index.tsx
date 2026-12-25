"use client";

import type { ComponentType } from "react";
import { listBlockDefinitions } from "@/lib/cms/blocks/registry";
import { useEditorStore } from "@/stores/editorStore";
import { BannerForm } from "./BannerForm";
import { ImageTextForm } from "./ImageTextForm";
import { RichTextForm } from "./RichTextForm";
import { GalleryForm } from "./GalleryForm";
import { FaqForm } from "./FaqForm";
import { FeatureCardsForm } from "./FeatureCardsForm";
import { QuotesForm } from "./QuotesForm";
import { VideoForm } from "./VideoForm";
import { ProductHighlightsForm } from "./ProductHighlightsForm";
import { ContactInfoForm } from "./ContactInfoForm";
import { DividerForm } from "./DividerForm";

/** 17.12 registry-driven mapping: block type -> its inspector form. Later block types register here. */
export const BLOCK_FORMS: Readonly<Record<string, ComponentType<{ sectionKey: string }>>> = {
  "rich-text": RichTextForm,
  "image-text": ImageTextForm,
  banner: BannerForm,
  gallery: GalleryForm, faq: FaqForm, "feature-cards": FeatureCardsForm, quotes: QuotesForm, video: VideoForm, "product-highlights": ProductHighlightsForm, "contact-info": ContactInfoForm, divider: DividerForm,
};

/** The registry type of a block key: the document's own record, else the key itself (core) or the longest registered type that prefixes it (`<type>-<id>`). */
export function blockTypeOf(blocks: Record<string, { type?: string }> | undefined, key: string): string {
  const meta = blocks?.[key];
  if (meta?.type) return meta.type;
  const hit = listBlockDefinitions().filter((d) => key === d.type || key.startsWith(`${d.type}-`)).sort((a, b) => b.type.length - a.type.length)[0];
  return hit?.type ?? key;
}

export function BlockForm({ sectionKey }: { sectionKey: string }) {
  const blocks = useEditorStore((s) => s.doc.blocks);
  const Form = BLOCK_FORMS[blockTypeOf(blocks, sectionKey)];
  return Form ? <Form sectionKey={sectionKey} /> : null;
}

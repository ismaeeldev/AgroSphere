// 17.12 / 17.16: human labels for the registry's layout variants (the owner never sees a raw id such as "cols-3"). Ids are strings.ts ids.
import type { StringId } from "./strings";

export const VARIANT_LABELS: Readonly<Record<string, StringId>> = {
  default: "blk.variant.default",
  narrow: "blk.variant.narrow",
  "image-right": "blk.variant.imageRight",
  "image-left": "blk.variant.imageLeft",
  centered: "blk.variant.centered",
  split: "blk.variant.split",
  "cols-2": "blk.variant.cols2",
  "cols-3": "blk.variant.cols3",
  "cols-4": "blk.variant.cols4",
  cards: "blk.variant.cards",
  stacked: "blk.variant.stacked",
  card: "blk.variant.card",
  line: "blk.variant.line",
  dots: "blk.variant.dots",
  space: "blk.variant.space",
};

/** The string id of a variant's label, or null for an unknown variant (the caller then shows a tidied id). */
export const variantLabelId = (variant: string): StringId | null => VARIANT_LABELS[variant] ?? null;

/** Last-resort readable text for a variant with no label: "cols-3" -> "Cols 3". */
export const tidyVariant = (variant: string): string => variant.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());

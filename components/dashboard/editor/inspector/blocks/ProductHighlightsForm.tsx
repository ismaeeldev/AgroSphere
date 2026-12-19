"use client";

import { HEADLINE_MAX } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { ProductPicker } from "./ProductPicker";
import { TextInputField, VariantField } from "./fields";

export function ProductHighlightsForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.productHighlights")} data-testid="form-product-highlights" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.productHighlights")}</h3>
      <VariantField sectionKey={sectionKey} blockType="product-highlights" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <ProductPicker sectionKey={sectionKey} />
    </section>
  );
}

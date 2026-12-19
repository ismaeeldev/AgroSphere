"use client";

import { HEADLINE_MAX, SUBHEADLINE_MAX } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { ImagePanel } from "../../ImagePanel";
import { TextAreaField, TextInputField, VariantField } from "./fields";

export function ImageTextForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.imageText")} data-testid="form-image-text" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.imageText")}</h3>
      <VariantField sectionKey={sectionKey} blockType="image-text" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <TextInputField sectionKey={sectionKey} field="subheadline" labelId="blk.subheadline" max={SUBHEADLINE_MAX} />
      <TextAreaField sectionKey={sectionKey} field="text" labelId="blk.text" max={1200} rows={6} />
      <TextInputField sectionKey={sectionKey} field="buttonLabel" labelId="blk.button.label" max={40} />
      <TextInputField sectionKey={sectionKey} field="buttonHref" labelId="blk.button.href" max={200} link />
      <ImagePanel sectionKey={sectionKey} />
    </section>
  );
}

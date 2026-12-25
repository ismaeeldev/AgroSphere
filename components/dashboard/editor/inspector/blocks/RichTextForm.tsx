"use client";

import { BODY_TEXT_MAX, HEADLINE_MAX } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { TextAreaField, TextInputField, VariantField } from "./fields";

export function RichTextForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.richText")} data-testid="form-rich-text" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.richText")}</h3>
      <VariantField sectionKey={sectionKey} blockType="rich-text" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <TextAreaField sectionKey={sectionKey} field="body" labelId="blk.richText.body" max={BODY_TEXT_MAX} helpId="blk.richText.help" rows={10} testId="rich-text-body" />
    </section>
  );
}

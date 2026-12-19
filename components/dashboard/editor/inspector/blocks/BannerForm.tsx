"use client";

import { HEADLINE_MAX, SUBHEADLINE_MAX } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { TextInputField, VariantField } from "./fields";

export function BannerForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.banner")} data-testid="form-banner" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.banner")}</h3>
      <VariantField sectionKey={sectionKey} blockType="banner" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <TextInputField sectionKey={sectionKey} field="subheadline" labelId="blk.subheadline" max={SUBHEADLINE_MAX} />
      <TextInputField sectionKey={sectionKey} field="buttonLabel" labelId="blk.button.label" max={40} />
      <TextInputField sectionKey={sectionKey} field="buttonHref" labelId="blk.button.href" max={200} link />
      <TextInputField sectionKey={sectionKey} field="secondaryLabel" labelId="blk.button2.label" max={40} />
      <TextInputField sectionKey={sectionKey} field="secondaryHref" labelId="blk.button2.href" max={200} link />
    </section>
  );
}

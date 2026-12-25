"use client";

import { HEADLINE_MAX } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import { ListItemEditor } from "../ListItemEditor";
import { TextInputField, VariantField } from "./fields";

export function FaqForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.faq")} data-testid="form-faq" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.faq")}</h3>
      <VariantField sectionKey={sectionKey} blockType="faq" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <ListItemEditor sectionKey={sectionKey} spec={getBlockDefinition("faq")!.fields.lists[0]} />
    </section>
  );
}

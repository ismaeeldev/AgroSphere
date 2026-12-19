"use client";

import { HEADLINE_MAX } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import { ListItemEditor } from "../ListItemEditor";
import { TextInputField, VariantField } from "./fields";

export function FeatureCardsForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.featureCards")} data-testid="form-feature-cards" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.featureCards")}</h3>
      <VariantField sectionKey={sectionKey} blockType="feature-cards" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <ListItemEditor sectionKey={sectionKey} spec={getBlockDefinition("feature-cards")!.fields.lists[0]} />
    </section>
  );
}

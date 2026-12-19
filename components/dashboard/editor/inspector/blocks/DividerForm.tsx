"use client";

import { t } from "@/lib/editor/strings";
import { VariantField } from "./fields";

export function DividerForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.divider")} data-testid="form-divider" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.divider")}</h3>
      <VariantField sectionKey={sectionKey} blockType="divider" />
    </section>
  );
}

"use client";

import { HEADLINE_MAX } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { TextInputField, VariantField, useBlockField } from "./fields";
import { isValidSpecial } from "@/lib/cms/blocks/field-validators";

export function VideoForm({ sectionKey }: { sectionKey: string }) {
  const v = useBlockField(sectionKey, "url");
  return (
    <section aria-label={t("blk.form.video")} data-testid="form-video" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.video")}</h3>
      <VariantField sectionKey={sectionKey} blockType="video" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <TextInputField sectionKey={sectionKey} field="url" labelId="blk.video.url" max={200} testId="video-url" />
      <p className="text-xs text-muted-foreground">{t("blk.video.url.hint")}</p>
      {v.value !== "" && !isValidSpecial("video", v.value.trim()) ? <p role="alert" className="text-xs text-destructive" data-testid="video-invalid">{t("blk.video.url.invalid")}</p> : null}
      <TextInputField sectionKey={sectionKey} field="videoTitle" labelId="blk.video.title" max={100} />
    </section>
  );
}

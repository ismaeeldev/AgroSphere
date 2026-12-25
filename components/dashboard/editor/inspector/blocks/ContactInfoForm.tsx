"use client";

import { HEADLINE_MAX } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { TextInputField, TextAreaField, VariantField } from "./fields";

export function ContactInfoForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.contactInfo")} data-testid="form-contact-info" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.contactInfo")}</h3>
      <VariantField sectionKey={sectionKey} blockType="contact-info" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <TextAreaField sectionKey={sectionKey} field="address" labelId="blk.contact.address" max={300} rows={3} />
      <TextInputField sectionKey={sectionKey} field="phone" labelId="blk.contact.phone" max={30} />
      <TextInputField sectionKey={sectionKey} field="email" labelId="blk.contact.email" max={120} />
      <TextAreaField sectionKey={sectionKey} field="hours" labelId="blk.contact.hours" max={400} rows={4} />
    </section>
  );
}

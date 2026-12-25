import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { EditableText } from "@/components/storefront/edit/Editable";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { isValidEmail, isValidPhone, phoneHref } from "@/lib/cms/blocks/field-validators";
import { pickVariant, readBodyFields, type BlockRow } from "./block-data";
import { BlockHeading } from "./BlockHeading";

// 17.12 Contact / map-less location: address, phone, email, opening hours (plain text). tel:/mailto: only for values that pass the strict validators.
export const CONTACT_INFO_VARIANTS = ["default", "card"] as const;

export function ContactInfoBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, CONTACT_INFO_VARIANTS, "default");
  const f = readBodyFields(row.body, 400);
  const address = (f.address ?? "").trim();
  const phone = (f.phone ?? "").trim();
  const email = (f.email ?? "").trim();
  const hours = (f.hours ?? "").trim();
  const okPhone = phone && isValidPhone(phone) ? phone : "";
  const okEmail = email && isValidEmail(email) ? email : "";
  const cls = "whitespace-pre-line text-base leading-relaxed text-foreground/90";
  const dt = "text-sm font-semibold uppercase tracking-wide text-muted-foreground";
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container>
          <BlockHeading text={row.headline} level={headingLevel} edit={edit} />
          <address className={`grid grid-cols-1 gap-6 not-italic sm:grid-cols-2 ${variant === "card" ? "rounded-3xl border border-border bg-card p-6 shadow-sm md:p-8" : ""}`}>
            {address && (<div><p className={dt}>Address</p><EditableText as="p" edit={edit} field="address" className={cls}>{address}</EditableText></div>)}
            {okPhone && (<div><p className={dt}>Phone</p><a href={phoneHref(okPhone)} className={`${cls} underline-offset-4 hover:underline`} {...(edit ? edit.fields.phone : {})}>{okPhone}</a></div>)}
            {okEmail && (<div><p className={dt}>Email</p><a href={`mailto:${okEmail}`} className={`${cls} break-all underline-offset-4 hover:underline`} {...(edit ? edit.fields.email : {})}>{okEmail}</a></div>)}
            {hours && (<div><p className={dt}>Opening hours</p><EditableText as="p" edit={edit} field="hours" className={cls}>{hours}</EditableText></div>)}
          </address>
        </Container>
      </section>
    </EditableBlock>
  );
}

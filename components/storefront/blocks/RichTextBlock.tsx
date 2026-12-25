import { createElement } from "react";
import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { pickVariant, type BlockRow } from "./block-data";
import { RichMarkdown } from "./RichMarkdown";

// 17.12 Rich text: optional heading + Markdown body (safe subset). Server component, zero client JS. The heading level is a prop (never a hard-coded h1).
export const RICH_TEXT_VARIANTS = ["default", "narrow"] as const;

export function RichTextBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, RICH_TEXT_VARIANTS, "default");
  const heading = row.headline?.trim();
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container className={variant === "narrow" ? "max-w-3xl" : undefined}>
          {heading &&
            createElement(`h${headingLevel}`, { className: "mb-4 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl", ...attrsFor(edit, "headline") }, heading)}
          <RichMarkdown text={row.body ?? ""} className="text-base leading-relaxed text-foreground/90" attrs={attrsFor(edit, "body")} />
        </Container>
      </section>
    </EditableBlock>
  );
}

import { createElement } from "react";
import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { EditableText } from "@/components/storefront/edit/Editable";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { blockStyleProps } from "@/lib/storefront/block-style";
import { pickVariant, readBodyFields, readButton, type BlockRow } from "./block-data";
import { BlockButton } from "./BlockButton";

// 17.12 Banner / call to action: headline, subheadline, up to two buttons. Without a style background the band uses the brand primary; any block background
// (style.background) replaces it. Contrast of explicit text colours is checked at edit/publish time (lib/cms/blocks/block-warnings.ts).
export const BANNER_VARIANTS = ["centered", "split"] as const;

export function BannerBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, BANNER_VARIANTS, "centered");
  const f = readBodyFields(row.body, 200);
  const primary = readButton(f.buttonLabel, f.buttonHref);
  const secondary = readButton(f.secondaryLabel, f.secondaryHref);
  const sp = blockStyleProps(row.style, { tenantId });
  const ownBg = !!sp && ("--blk-bg" in sp.vars || "--blk-bg-img" in sp.vars);
  const heading = row.headline?.trim();
  const sub = row.subheadline?.trim();
  const split = variant === "split";
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className={`section-padding ${ownBg ? "" : "bg-primary text-primary-foreground"}`}>
        <Container>
          <div className={split ? "flex flex-col gap-6 md:flex-row md:items-center md:justify-between" : "mx-auto flex max-w-3xl flex-col items-center gap-4 text-center"}>
            <div>
              {heading && createElement(`h${headingLevel}`, { className: "text-3xl font-extrabold tracking-tight md:text-4xl", ...attrsFor(edit, "headline") }, heading)}
              {sub && <EditableText as="p" edit={edit} field="subheadline" className="mt-3 text-base leading-relaxed opacity-90">{sub}</EditableText>}
            </div>
            {(primary || secondary) && (
              <div className={`flex flex-wrap gap-3 ${split ? "" : "justify-center"}`}>
                {primary && <BlockButton label={primary.label} href={primary.href} field="buttonLabel" edit={edit} />}
                {secondary && <BlockButton label={secondary.label} href={secondary.href} field="secondaryLabel" edit={edit} secondary />}
              </div>
            )}
          </div>
        </Container>
      </section>
    </EditableBlock>
  );
}

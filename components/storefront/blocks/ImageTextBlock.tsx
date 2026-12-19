import { createElement, type CSSProperties } from "react";
import Image from "next/image";
import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { EditableText, EditableImage } from "@/components/storefront/edit/Editable";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { isImageDecorative } from "@/lib/cms/style-schema";
import { imageCropVars } from "@/lib/storefront/block-style";
import { pickVariant, readBodyFields, readButton, readImage, type BlockRow } from "./block-data";
import { BlockButton } from "./BlockButton";

// 17.12 Image + text. Layout contract with globals.css `[data-blk-order]`: a `grid lg:grid-cols-12` whose LAST child is the `lg:col-span-6` image column, so
// mobileOrder="image-first" lifts the image above the text below `lg` (text first by default). Variant image-left flips the columns from `lg` up only.
export const IMAGE_TEXT_VARIANTS = ["image-right", "image-left"] as const;
const ASPECT_CSS: Record<string, string> = { "1:1": "1 / 1", "4:3": "4 / 3", "3:2": "3 / 2", "16:9": "16 / 9", "3:4": "3 / 4", "2:3": "2 / 3" };

export function ImageTextBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, IMAGE_TEXT_VARIANTS, "image-right");
  const f = readBodyFields(row.body);
  const button = readButton(f.buttonLabel, f.buttonHref);
  const src = readImage(row.imageUrl, tenantId);
  const decorative = isImageDecorative(row.style, "image");
  const alt = decorative ? "" : (row.imageAlt ?? "").trim();
  const crop = imageCropVars(row.style, "image");
  const frame: CSSProperties = { aspectRatio: crop && ASPECT_CSS[crop.aspect] ? ASPECT_CSS[crop.aspect] : "4 / 3" };
  const pos: CSSProperties | undefined = crop ? { objectPosition: `${crop.vars["--focal-x"]} ${crop.vars["--focal-y"]}` } : undefined;
  const heading = row.headline?.trim();
  const text = (f.text ?? "").trim();
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container>
          <div className={`grid grid-cols-1 items-center gap-10 ${src ? "lg:grid-cols-12 lg:gap-14" : ""}`}>
            <div className={src ? "lg:col-span-6" : undefined}>
              {heading && createElement(`h${headingLevel}`, { className: "mb-4 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl", ...attrsFor(edit, "headline") }, heading)}
              {text && <EditableText as="p" edit={edit} field="text" className="whitespace-pre-line text-base leading-relaxed text-muted-foreground">{text}</EditableText>}
              {button && <div className="mt-6"><BlockButton label={button.label} href={button.href} field="buttonLabel" edit={edit} /></div>}
            </div>
            {src && (
              <EditableImage edit={edit} field="image" className={`relative w-full overflow-hidden rounded-3xl ${variant === "image-left" ? "lg:order-first " : ""}lg:col-span-6`}>
                <div className="relative w-full" style={frame}>
                  <Image src={src} alt={alt} fill sizes="(min-width:1024px) 50vw, 100vw" className="object-cover" style={pos} unoptimized={!src.startsWith("/")} />
                </div>
              </EditableImage>
            )}
          </div>
        </Container>
      </section>
    </EditableBlock>
  );
}

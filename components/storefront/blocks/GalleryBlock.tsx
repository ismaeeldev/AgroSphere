import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { pickVariant, readImage, type BlockRow } from "./block-data";
import { readList } from "./block-lists";
import { BlockHeading } from "./BlockHeading";
import { GalleryLightbox, type GalleryImage } from "./GalleryLightbox";

// 17.12 Gallery: up to 12 tenant images (each re-validated at render), per-image alt or decorative flag, columns by variant. Lightbox = client island.
export const GALLERY_VARIANTS = ["cols-3", "cols-2", "cols-4"] as const;
const COLS: Record<string, string> = { "cols-2": "grid-cols-2", "cols-3": "grid-cols-2 sm:grid-cols-3", "cols-4": "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" };

export function GalleryBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, GALLERY_VARIANTS, "cols-3");
  const images: GalleryImage[] = [];
  for (const it of readList(row.body, "images", 12, 300)) {
    const src = readImage(it.image ?? null, tenantId);
    if (!src) continue;
    images.push({ src, alt: it.decorative === "1" ? "" : (it.alt ?? "").trim().slice(0, 125) });
  }
  if (images.length === 0) return null;
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container>
          <BlockHeading text={row.headline} level={headingLevel} edit={edit} />
          <GalleryLightbox images={images} colsClass={COLS[variant]} />
        </Container>
      </section>
    </EditableBlock>
  );
}

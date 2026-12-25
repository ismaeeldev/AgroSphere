import Image from "next/image";
import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { pickVariant, readImage, type BlockRow } from "./block-data";
import { readList } from "./block-lists";
import { BlockHeading } from "./BlockHeading";

// 17.12 Testimonials (tenant-authored): 1-9 quotes, PLAIN TEXT only (no markdown), optional tenant-uploaded photo (decorative: the name sits beside it).
export const QUOTES_VARIANTS = ["cards", "stacked"] as const;

export function QuotesBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, QUOTES_VARIANTS, "cards");
  const items = readList(row.body, "items", 9, 500).filter((i) => (i.text ?? "").trim());
  if (items.length === 0) return null;
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container>
          <BlockHeading text={row.headline} level={headingLevel} edit={edit} />
          <ul className={variant === "cards" ? "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3" : "mx-auto flex max-w-3xl flex-col gap-6"}>
            {items.map((it, i) => {
              const photo = readImage(it.photo ?? null, tenantId);
              return (
                <li key={i}>
                  <figure className="h-full rounded-3xl border border-border bg-card p-6 shadow-sm">
                    <blockquote className="whitespace-pre-line text-base leading-relaxed text-foreground/90">{it.text.trim()}</blockquote>
                    <figcaption className="mt-5 flex items-center gap-3">
                      {photo && <Image src={photo} alt="" width={44} height={44} className="size-11 rounded-full object-cover" unoptimized={!photo.startsWith("/")} />}
                      <span>
                        {it.name?.trim() && <span className="block text-sm font-bold text-foreground">{it.name.trim()}</span>}
                        {it.role?.trim() && <span className="block text-sm text-muted-foreground">{it.role.trim()}</span>}
                      </span>
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ul>
        </Container>
      </section>
    </EditableBlock>
  );
}

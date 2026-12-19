import Link from "next/link";
import { Circle } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { LINK_REL_EXTERNAL, isExternalLink } from "@/lib/cms/links";
import { getSectionIcon } from "@/components/storefront/sections/section-icons";
import { pickVariant, readButton, type BlockRow } from "./block-data";
import { readList } from "./block-lists";
import { BlockHeading } from "./BlockHeading";

// 17.12 Feature / benefit cards: 1-6 cards (icon from the existing closed enum, title, text, optional validated link). Server component, no client JS.
export const FEATURE_CARDS_VARIANTS = ["cols-3", "cols-2"] as const;

export function FeatureCardsBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, FEATURE_CARDS_VARIANTS, "cols-3");
  const items = readList(row.body, "items", 6, 400).filter((i) => (i.title ?? "").trim() || (i.text ?? "").trim());
  if (items.length === 0 && !row.headline?.trim()) return null;
  const sub = headingLevel === 2 ? 3 : 4;
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container>
          <BlockHeading text={row.headline} level={headingLevel} edit={edit} />
          <ul className={`grid grid-cols-1 gap-6 sm:grid-cols-2 ${variant === "cols-3" ? "lg:grid-cols-3" : ""}`}>
            {items.map((it, i) => {
              const Icon = getSectionIcon(it.icon, Circle);
              const link = readButton("x", it.href);
              const external = link ? isExternalLink(link.href) : false;
              const title = (it.title ?? "").trim();
              return (
                <li key={i} className="rounded-3xl border border-border bg-card p-6 shadow-sm">
                  <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary-ink"><Icon className="size-5" aria-hidden="true" /></span>
                  {title && (sub === 3 ? <h3 className="text-lg font-bold text-foreground">{title}</h3> : <h4 className="text-lg font-bold text-foreground">{title}</h4>)}
                  {it.text?.trim() && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{it.text.trim()}</p>}
                  {link && (external
                    ? <a href={link.href} target="_blank" rel={LINK_REL_EXTERNAL} className="mt-4 inline-block text-sm font-semibold text-primary-ink underline-offset-4 hover:underline">Learn more<span className="sr-only"> about {title}</span></a>
                    : <Link href={link.href} className="mt-4 inline-block text-sm font-semibold text-primary-ink underline-offset-4 hover:underline">Learn more<span className="sr-only"> about {title}</span></Link>)}
                </li>
              );
            })}
          </ul>
        </Container>
      </section>
    </EditableBlock>
  );
}

import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { JsonLd } from "@/components/marketing/JsonLd";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { pickVariant, type BlockRow } from "./block-data";
import { readList } from "./block-lists";
import { BlockHeading } from "./BlockHeading";
import { RichMarkdown } from "./RichMarkdown";

// 17.12 FAQ accordion: native <details>/<summary> (keyboard + screen reader support built in, zero client JS). Markdown answers via the safe renderer.
// FAQPage JSON-LD (visitor mode only), capped at 15 items, answers as plain text, escaped by the shared JsonLd helper ("<" -> \u003c).
export const FAQ_VARIANTS = ["default", "narrow"] as const;
export const FAQ_JSONLD_MAX = 15;

const plain = (md: string): string => md.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_#`>]/g, "").replace(/^\s*(?:[-]|\d{1,3}[.)])\s+/gm, "").replace(/\s+/g, " ").trim().slice(0, 1000);

export function faqJsonLd(items: { question?: string; answer?: string }[]): Record<string, unknown> | null {
  const qa = items.filter((i) => i.question?.trim() && i.answer?.trim()).slice(0, FAQ_JSONLD_MAX);
  if (qa.length === 0) return null;
  return { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qa.map((i) => ({ "@type": "Question", name: i.question!.trim(), acceptedAnswer: { "@type": "Answer", text: plain(i.answer!) } })) };
}

export function FaqBlock({ row, edit, tenantId, headingLevel = 2 }: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const variant = pickVariant(row.variant, FAQ_VARIANTS, "default");
  const items = readList(row.body, "items", FAQ_JSONLD_MAX, 1000).filter((i) => (i.question ?? "").trim());
  if (items.length === 0) return null;
  const ld = edit ? null : faqJsonLd(items);
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container className={variant === "narrow" ? "max-w-3xl" : undefined}>
          <BlockHeading text={row.headline} level={headingLevel} edit={edit} />
          <div className="divide-y divide-border rounded-3xl border border-border bg-card">
            {items.map((it, i) => (
              <details key={i} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                  <span>{it.question.trim()}</span>
                  <span aria-hidden="true" className="text-xl leading-none text-muted-foreground transition-transform group-open:rotate-45 motion-reduce:transition-none">+</span>
                </summary>
                <RichMarkdown text={it.answer ?? ""} className="mt-3 text-sm leading-relaxed text-muted-foreground" />
              </details>
            ))}
          </div>
          {ld && <JsonLd data={ld} />}
        </Container>
      </section>
    </EditableBlock>
  );
}

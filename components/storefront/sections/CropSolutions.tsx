import { createElement } from "react";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { Reveal, Stagger, StaggerItem } from "@/components/shared/Reveal";
import { ArrowUpRight, Search } from "lucide-react";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";
import { getSectionIcon } from "./section-icons";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { EditableText, EditableItem } from "@/components/storefront/edit/Editable";

// Map a problem label ("Insect Control", "Weed Control", "Fungal Diseases") to the store's own
// category whose name matches, so the tile opens a useful filtered catalog. No match (e.g.
// "Browse All") opens the full catalog. Nothing here is invented: it only picks among live categories.
function hrefFor(label: string, categories: { id: string; name: string }[]): string {
  const l = label.toLowerCase();
  const keys = l.includes("insect") || l.includes("pest") ? ["insect", "pest"]
    : l.includes("weed") || l.includes("herb") ? ["herb", "weed"]
    : l.includes("fung") || l.includes("disease") || l.includes("blight") ? ["fung", "disease"]
    : l.includes("organic") ? ["organic"]
    : l.includes("nutri") || l.includes("fert") || l.includes("growth") ? ["fert", "growth", "nutri"]
    : [];
  const hit = keys.length ? categories.find((c) => keys.some((k) => c.name.toLowerCase().includes(k))) : undefined;
  return hit ? `/products?category=${encodeURIComponent(hit.id)}` : "/products";
}

// Headline, intro and each problem tile's icon/label come from the tenant's `home/crop-solutions` row.
export function CropSolutions({ content, categories, edit }: { content: ResolvedSection<"crop-solutions">; categories: { id: string; name: string }[]; edit?: SectionEdit }) {
  const { headline, subheadline, body } = content;

  return (
    <section className="section-padding relative overflow-hidden bg-gradient-to-b from-background to-muted">
      <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute -left-24 top-10 h-80 w-80 rounded-full bg-secondary/15 blur-3xl" />
      <Container className="relative">
        <Reveal className="mx-auto mb-12 max-w-3xl text-center">
          <span className="mb-3 inline-flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.16em] text-primary-ink">
            <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
            Solution finder
            <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
          </span>
          <EditableText as="h2" edit={edit} field="headline" className="mb-4 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl lg:text-[2.6rem] lg:leading-[1.12]">
            <Highlighted text={headline} highlight={body.highlight} attrs={attrsFor(edit, "highlight")} />
          </EditableText>
          {subheadline && <EditableText as="p" edit={edit} field="subheadline" className="mx-auto max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">{subheadline}</EditableText>}
        </Reveal>

        <Stagger className="mx-auto grid max-w-6xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {body.items.map((problem, i) => (
            <StaggerItem key={`${i}-${problem.label}`} className="h-full">
              <EditableItem
                as={Link}
                edit={edit}
                field={`item:items:${i}`}
                href={hrefFor(problem.label, categories)}
                className="group relative flex h-full min-h-[11rem] flex-col justify-between overflow-hidden rounded-3xl border border-border/70 bg-card p-6 shadow-[0_12px_32px_-26px_rgba(17,59,19,0.45)] outline-none transition-all duration-500 hover:-translate-y-2 hover:border-transparent hover:shadow-[0_32px_56px_-26px_rgba(17,59,19,0.6)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span aria-hidden="true" className="absolute inset-0 -z-0 origin-bottom scale-y-0 bg-gradient-to-br from-primary-mid via-primary to-primary-glass transition-transform duration-500 ease-out group-hover:scale-y-100 group-focus-visible:scale-y-100" />
                <span className="relative flex items-start justify-between">
                  <EditableText edit={edit} field={`list:items:${i}:icon`} className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary-ink transition-all duration-500 group-hover:rotate-[-6deg] group-hover:scale-110 group-hover:bg-white/15 group-hover:text-white">
                    {createElement(getSectionIcon(problem.icon, Search), { size: 28, "aria-hidden": true })}
                  </EditableText>
                  <ArrowUpRight className="h-5 w-5 text-muted-foreground transition-all duration-500 group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-white" aria-hidden="true" />
                </span>
                <span className="relative mt-8">
                  <EditableText edit={edit} field={`list:items:${i}:label`} className="block text-lg font-extrabold tracking-tight text-foreground transition-colors duration-500 group-hover:text-white">{problem.label}</EditableText>
                  <span className="mt-1 block text-sm text-muted-foreground transition-colors duration-500 group-hover:text-white/80">Show matching products</span>
                </span>
              </EditableItem>
            </StaggerItem>
          ))}
        </Stagger>
      </Container>
    </section>
  );
}

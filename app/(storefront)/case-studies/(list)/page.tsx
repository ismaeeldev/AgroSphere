import { CmsPageBanner } from "@/components/storefront/layout/CmsPageBanner";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { EditableText } from "@/components/storefront/edit/Editable";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TrendingUp } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { CaseCard } from "@/components/storefront/case-studies/CaseCard";
import { CaseFilters } from "@/components/storefront/case-studies/CaseFilters";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getPublishedCases, getPublishedTags, parseTagParam } from "@/lib/storefront/case-studies";
import { getPageCopy } from "@/lib/storefront/page-copy";

// Module 10.2 (SRS 4.5) - the public case-studies grid. Previously a client page over the hardcoded array
// array; now a Server Component reading THIS tenant's PUBLISHED case studies only.
// Filter chips are the live union of published tags (one raw SQL query) and are URL-driven (?tag=),
// so a filtered view is shareable and needs no client JS. The optional-page visibility gate (Module
// 9.6) lives in this segment's layout.tsx.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export default async function CaseStudiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;
  const tenantId = resolved.tenant.tenantId;

  const tag = parseTagParam((await searchParams).tag);
  const [cases, tags, copy] = await Promise.all([getPublishedCases(tenantId, tag), getPublishedTags(tenantId), getPageCopy("case-studies")]);
  // SRS 3.10.2: the tenant's published page-header / closing-banner copy (built-in copy when none).
  const hdr = copy["page-header"];
  const cta = copy["cta-banner"];
  // Empty-state only when the store has NO published case study at all (tags come from published rows).
  const editMode = await isEditModeFor(tenantId); // 17.10 10.3a: false for every visitor
  const eHdr = editMode ? buildSectionEdit("case-studies", "page-header") : undefined;
  const eCta = editMode ? buildSectionEdit("case-studies", "cta-banner") : undefined;
  const storeEmpty = tags.length === 0 && cases.length === 0 && !tag;

  return (
    <div className="min-h-svh bg-background pt-28 pb-20">
      <CmsPageBanner copy={hdr} edit={eHdr} tenantId={tenantId} image="/images/storefront/banner-harvest.webp" eyebrow="Proof, not promises" defaultTitle={<>Real results from <span className="text-secondary">real farms</span></>} defaultIntro="See what farmers achieved before and after. Filter by the problem you are facing." />
      <Container>

        <TemplateShell pageKey="case-studies" tenantId={tenantId} editMode={editMode} regionId="case-study-list" regionLabel="Case study list (live)">
        {storeEmpty ? (
          <EmptyState
            icon={TrendingUp}
            title="No case studies yet"
            description="Check back soon to see real results from farmers using our products."
          />
        ) : (
          <CaseFilters tags={tags} activeTag={tag} key="filters">
            {cases.length === 0 ? (
              <div className="animate-in fade-in-0 py-8 text-center duration-300">
                <p className="text-lg font-semibold">No case studies match this filter</p>
                <Link href="/case-studies" className={`mt-2 inline-flex min-h-11 items-center rounded text-sm text-primary-ink underline underline-offset-4 ${FOCUS_RING}`}>
                  Show all case studies
                </Link>
              </div>
            ) : (
              <div key={tag ?? "all"} className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {cases.map((c, i) => (
                  <CaseCard key={c.id} study={c} as="h2" index={i} />
                ))}
              </div>
            )}
          </CaseFilters>
        )}
        </TemplateShell>

        {cta && (cta.headline || cta.subheadline || cta.body) && (
          <EditableBlock edit={eCta} style={cta.style} deviceVisibility={cta.deviceVisibility} tenantId={tenantId}>
          <section aria-label="Closing banner" className="mt-12 rounded-2xl bg-primary-glass px-6 py-8 text-white sm:px-10">
            {cta.headline && <EditableText as="h2" edit={eCta} field="headline" className="text-2xl font-bold">{cta.headline}</EditableText>}
            {cta.subheadline && <EditableText as="p" edit={eCta} field="subheadline" className="mt-2 max-w-2xl text-base">{cta.subheadline}</EditableText>}
            {cta.body && <EditableText as="p" edit={eCta} field="body" className="mt-2 max-w-2xl whitespace-pre-line text-sm">{cta.body}</EditableText>}
          </section>
          </EditableBlock>
        )}

        <p className="mt-12 border-t pt-4 text-xs text-muted-foreground">{"individual results may vary; not independently verified by AgroSphere"}</p>
      </Container>
    </div>
  );
}

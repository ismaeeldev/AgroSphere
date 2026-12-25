import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { ConfidenceBar } from "@/components/storefront/case-studies/ConfidenceBar";
import { BeforeAfterSlider } from "@/components/storefront/case-studies/BeforeAfterSlider";
import { LinkPending } from "@/components/shared/LinkPending";
import { Reveal } from "@/components/storefront/case-studies/Reveal";
import { CaseCard } from "@/components/storefront/case-studies/CaseCard";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { notFoundMetadata } from "@/lib/storefront/not-found-metadata";
import { getPublishedCase, getPublishedCases, getSimilarCases } from "@/lib/storefront/case-studies";
import { safeSlice } from "@/lib/safe-slice";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";

// Module 10.2 (SRS 4.5) - server-rendered case-study detail. Everything is fetched HERE (no client
// useEffect). A nonexistent id, a draft, a later-unpublished case study and another tenant's id all
// call the same notFound(), so a visitor cannot tell "doesn't exist" from "not published".

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
// Static stat tile: tokens only, no hover lift (it is not interactive).
const STAT_CARD = "min-w-0 rounded-3xl border border-border/60 bg-card p-6 shadow-sm";

interface Props {
  params: Promise<{ id: string }>;
}

async function load(params: Props["params"]) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const { id } = await params;
  let caseId = id;
  try {
    caseId = decodeURIComponent(id);
  } catch {
    // malformed escape: look it up as-is (will not match -> 404)
  }
  const study = await getPublishedCase(resolved.tenant.tenantId, caseId);
  return study ? { tenantId: resolved.tenant.tenantId, study } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const loaded = await load(params);
  // Neutral: the segment layout would otherwise lend this 404 the case-studies list page SEO (description / og tags).
  if (!loaded) return notFoundMetadata("Case study");
  const { study } = loaded;
  const description = safeSlice(study.problem, 160) || undefined;
  const image = study.afterImage || study.beforeImage || undefined;
  // SF-A: the segment layout contributes the case-studies LIST page's SEO (og:title / og:description); without an own openGraph the
  // detail page would share that list-level preview. Canonical is the study's own path (absolute via the layout's metadataBase).
  return {
    title: study.title,
    description,
    alternates: { canonical: `/case-studies/${study.id}` },
    openGraph: { title: study.title, description, type: "article", ...(image ? { images: [{ url: image }] } : {}) },
  };
}

export default async function CaseStudyDetailPage({ params }: Props) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;
  const loaded = await load(params);
  if (!loaded) notFound();
  const { tenantId, study } = loaded;

  const similarCases = await getSimilarCases(tenantId, { id: study.id, tags: study.tags, crop: study.crop });
  // No genuinely similar case: still offer the visitor somewhere to go next (the store's other results) instead of a dead end.
  const hasSimilar = similarCases.length > 0;
  const similar = hasSimilar ? similarCases : (await getPublishedCases(tenantId, null)).filter((c) => c.id !== study.id).slice(0, 4);
  const narrative = [
    { label: "The problem", text: study.problem },
    { label: "The solution", text: study.solution },
    { label: "The result", text: study.result },
  ].filter((b) => b.text.trim());

  const editMode = await isEditModeFor(tenantId); // 17.10 10.3b

  return (
    <TemplateShell pageKey="case-studies" tenantId={tenantId} editMode={editMode} regionId="case-study-body" regionLabel="Case study body (tenant data)">
    <div className="min-h-svh bg-background pt-28 pb-20">
      <Container>
        <Link
          href="/case-studies"
          className={`group/back mb-6 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground transition-colors hover:text-foreground ${FOCUS_RING}`}
        >
          <ArrowLeft className="h-4 w-4 transition-transform duration-300 group-hover/back:-translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
          All case studies
        </Link>

        <header className="mb-8 max-w-3xl animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none">
          {study.tags.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {study.tags.map((t) => (
                <Link
                  key={t}
                  href={`/case-studies?tag=${encodeURIComponent(t)}`}
                  className={`inline-flex min-h-11 items-center rounded-full border bg-card px-4 text-xs font-medium capitalize transition-[background-color,transform] duration-200 hover:bg-muted active:scale-95 motion-reduce:transition-none ${FOCUS_RING}`}
                >
                  {t}
                </Link>
              ))}
            </div>
          )}
          <h1 className="break-words text-3xl font-extrabold tracking-tight md:text-5xl">{study.title}</h1>
        </header>

        <div className="animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none [animation-delay:80ms]">
          <BeforeAfterSlider before={study.beforeImage} after={study.afterImage} label={study.title} />
        </div>

        <dl className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-4 animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none [animation-delay:160ms]">
          {study.yieldIncrease && (
            <div className={STAT_CARD}>
              <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Yield</dt>
              <dd className="mt-1 break-words text-3xl font-black tracking-tight text-primary-ink">{study.yieldIncrease}</dd>
            </div>
          )}
          <div className={STAT_CARD}>
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Crop</dt>
            <dd className="mt-1 break-words text-lg font-semibold">{study.crop}</dd>
          </div>
          <div className={STAT_CARD}>
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Location</dt>
            <dd className="mt-1 break-words text-lg font-semibold">{study.location}</dd>
          </div>
          {study.duration && (
            <div className={STAT_CARD}>
              <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Duration</dt>
              <dd className="mt-1 break-words text-lg font-semibold">{study.duration}</dd>
            </div>
          )}
        </dl>

        <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-10">
            {narrative.length > 0 && (
              <section className="space-y-6 animate-in fade-in-0 duration-500 [animation-delay:220ms] [animation-fill-mode:backwards] motion-reduce:animate-none">
                {narrative.map((b) => (
                  <div key={b.label}>
                    <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{b.label}</h2>
                    <p className="mt-2 whitespace-pre-line break-words text-base leading-relaxed">{b.text}</p>
                  </div>
                ))}
              </section>
            )}

            {study.timeline.length > 0 && (
              <Reveal><section aria-labelledby="timeline-heading">
                <h2 id="timeline-heading" className="mb-6 text-2xl font-bold">
                  Timeline
                </h2>
                <ol className="relative space-y-6 border-l-2 border-border pl-6">
                  {study.timeline.map((e, i) => (
                    <li key={i} className="relative">
                      <span className="absolute -left-[2.1rem] top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground ring-4 ring-background">
                        {e.day}
                      </span>
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Day {e.day}</p>
                      <h3 className="mt-0.5 break-words font-semibold">{e.title}</h3>
                      {e.description && <p className="mt-1 break-words text-sm text-muted-foreground">{e.description}</p>}
                    </li>
                  ))}
                </ol>
              </section></Reveal>
            )}
          </div>

          <aside className="space-y-6 lg:sticky lg:top-28 lg:self-start">
            {/* Spec 10.2 item 6: 0 and 100 both render (0 = empty bar, "0%"). */}
            {(
              <section className="rounded-2xl border bg-card p-5" aria-labelledby="confidence-heading">
                <h2 id="confidence-heading" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  Confidence
                </h2>
                <div className="mt-3 flex items-center gap-3">
                  <ConfidenceBar value={study.successRate} />
                  <span className="text-sm font-mono" data-testid="success-rate">
                    {study.successRate}%
                  </span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Success rate reported for this case.</p>
              </section>
            )}

            {study.product && (
              <section className="rounded-2xl border bg-card p-5" aria-labelledby="product-heading" data-testid="product-used">
                <h2 id="product-heading" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  Product Used
                </h2>
                <div className="mt-3 flex items-center gap-3">
                  {study.product.image && (
                    // eslint-disable-next-line @next/next/no-img-element -- remote tenant image
                    <img src={study.product.image} alt="" className="h-16 w-16 rounded-xl border object-cover" />
                  )}
                  <p className="min-w-0 break-words font-semibold">{study.product.name}</p>
                </div>
                {study.product.live ? (
                  <Link
                    href={`/products/${study.product.id}`}
                    className={`mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-[opacity,transform] duration-200 hover:opacity-90 active:scale-[0.98] has-[[data-pending=true]]:pointer-events-none has-[[data-pending=true]]:opacity-80 motion-reduce:transition-none ${FOCUS_RING}`}
                  >
                    <span>View Product</span>
                    <LinkPending />
                  </Link>
                ) : (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm italic text-muted-foreground">This product is no longer available</p>
                    <Link href="/products" className={`inline-flex min-h-11 items-center rounded text-sm text-primary-ink underline underline-offset-4 ${FOCUS_RING}`}>
                      Browse our current products
                    </Link>
                  </div>
                )}
              </section>
            )}
          </aside>
        </div>

        {similar.length > 0 && (
          <Reveal className="mt-14"><section aria-labelledby="similar-heading">
            <h2 id="similar-heading" className="mb-5 text-2xl font-bold">
              {hasSimilar ? "Similar Cases" : "More farm results"}
            </h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {similar.map((c) => (
                <CaseCard key={c.id} study={c} compact />
              ))}
            </div>
          </section></Reveal>
        )}

        <p className="mt-8 border-t pt-4 text-xs text-muted-foreground">{"individual results may vary; not independently verified by AgroSphere"}</p>
      </Container>
    </div>
    </TemplateShell>
  );
}

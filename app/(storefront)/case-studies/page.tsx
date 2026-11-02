import Link from "next/link";
import { notFound } from "next/navigation";
import { TrendingUp } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { CaseCard } from "@/components/storefront/case-studies/CaseCard";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getPublishedCases, getPublishedTags, parseTagParam } from "@/lib/storefront/case-studies";

// Module 10.2 (SRS 4.5) - the public case-studies grid. Previously a client page over the hardcoded
// data/case-studies.ts; now a Server Component reading THIS tenant's PUBLISHED case studies only.
// Filter chips are the live union of published tags (one raw SQL query) and are URL-driven (?tag=),
// so a filtered view is shareable and needs no client JS. The optional-page visibility gate (Module
// 9.6) lives in this segment's layout.tsx.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const CHIP = `inline-flex h-11 items-center rounded-full border px-5 text-sm font-medium capitalize transition-colors ${FOCUS_RING}`;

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
  const [cases, tags] = await Promise.all([getPublishedCases(tenantId, tag), getPublishedTags(tenantId)]);
  // Empty-state only when the store has NO published case study at all (tags come from published rows).
  const storeEmpty = tags.length === 0 && cases.length === 0 && !tag;

  return (
    <div className="min-h-screen bg-background pt-28 pb-20">
      <Container>
        <header className="page-rise mb-10 max-w-2xl">
          <p className="mb-3 text-sm font-semibold uppercase tracking-wider text-secondary">Proof, not promises</p>
          <h1 className="text-4xl font-extrabold tracking-tight md:text-5xl">Real results from real farms</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            See what farmers achieved before and after. Filter by the problem you are facing.
          </p>
        </header>

        {storeEmpty ? (
          <EmptyState
            icon={TrendingUp}
            title="No case studies yet"
            description="Check back soon to see real results from farmers using our products."
          />
        ) : (
          <>
            {tags.length > 0 && (
              <nav aria-label="Filter case studies by problem" className="mb-8 flex flex-wrap gap-2">
                <Link
                  href="/case-studies"
                  aria-current={!tag ? "page" : undefined}
                  className={`${CHIP} ${!tag ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}
                >
                  All
                </Link>
                {tags.map((t) => (
                  <Link
                    key={t}
                    href={`/case-studies?tag=${encodeURIComponent(t)}`}
                    aria-current={tag === t ? "page" : undefined}
                    className={`${CHIP} ${tag === t ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}
                  >
                    {t}
                  </Link>
                ))}
              </nav>
            )}

            {cases.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-lg font-semibold">No case studies match this filter</p>
                <Link href="/case-studies" className={`mt-2 inline-block rounded text-sm text-primary underline underline-offset-4 ${FOCUS_RING}`}>
                  Show all case studies
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {cases.map((c) => (
                  <CaseCard key={c.id} study={c} />
                ))}
              </div>
            )}
          </>
        )}

        <p className="mt-12 border-t pt-4 text-xs text-muted-foreground">{"individual results may vary; not independently verified by AgroSphere"}</p>
      </Container>
    </div>
  );
}

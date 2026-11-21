import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { Eyebrow } from "@/components/marketing/ui";
import { Reveal } from "@/components/marketing/motion";
import { FinalCta } from "@/components/marketing/FinalCta";
import { CHANGELOG } from "@/lib/marketing-changelog";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { withSeo } from "@/lib/seo/marketing-meta";

export const metadata: Metadata = withSeo("/changelog", {
  title: "What's new",
  description: "What the AgroSphere platform does today: payments, analytics, AI agronomy, field officers, storefronts and security.",
});

export default function ChangelogPage() {
  return (
    <>
      <div className="pb-24 pt-28 sm:pt-32">
        <Container>
          <div className="mx-auto flex max-w-3xl mk-rise mk-rise-1 flex-col items-center gap-4 text-center">
            <Eyebrow>What&apos;s new</Eyebrow>
            <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">What the platform does today</h1>
            <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">
              Everything below is live in the product. Want to see it first-hand? <Link href="/features" className="font-medium text-primary-ink underline-offset-4 hover:underline">Browse the features</Link>.
            </p>
          </div>

          <ol className="relative mx-auto mt-16 max-w-3xl border-l border-border pl-8 sm:pl-10">
            {CHANGELOG.map((e) => (
              <li key={e.id} className="relative pb-12 last:pb-0">
                <span aria-hidden="true" className="absolute -left-[2.45rem] top-1.5 flex size-4 items-center justify-center rounded-full bg-background ring-2 ring-border sm:-left-[3.05rem]"><span className="size-1.5 rounded-full bg-brand-action" /></span>
                <Reveal>
                  <article className="mk-card rounded-2xl bg-card p-6 ring-1 ring-foreground/10">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-ink">{e.area}</span>
                      {e.plan && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wider text-foreground/70">{e.plan}</span>}
                    </div>
                    <h2 className="mt-2 font-display text-2xl font-semibold leading-snug tracking-[-0.01em] text-foreground">{e.title}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">{e.summary}</p>
                    <ul className="mt-4 grid gap-2 text-sm text-foreground/85">
                      {e.points.map((p) => (
                        <li key={p} className="flex items-start gap-2.5"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-secondary" />{p}</li>
                      ))}
                    </ul>
                  </article>
                </Reveal>
              </li>
            ))}
          </ol>
        </Container>
      </div>
      <FinalCta demoUrl={tenantStoreUrl("demo")} />
    </>
  );
}

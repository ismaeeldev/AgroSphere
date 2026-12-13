import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, BadgeCheck, Quote, User } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { Reveal } from "@/components/shared/Reveal";
import { PageBanner } from "@/components/storefront/layout/PageBanner";
import { SafeImg } from "@/components/storefront/sections/SafeImg";
import { SafeMarkdown } from "@/components/storefront/about/SafeMarkdown";
import { getSectionIcon } from "@/components/storefront/sections/section-icons";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getAboutContent } from "@/lib/storefront/about-content";

// SF3: the tenant-editable About page (CMS pageKey "about"). Server Component: copy comes from the tenant's own published (or, with a
// preview token, draft) SectionContent rows. Sections that are empty are simply omitted. All tenant text is rendered through React
// (escaped) or the safe Markdown subset; photos are the tenant's own Cloudinary uploads (validated on save and again on read).

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function SectionHead({ heading, intro }: { heading: string; intro?: string }) {
  if (!heading && !intro) return null;
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center">
      {heading && <h2 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">{heading}</h2>}
      {intro && <p className="mt-3 text-base text-muted-foreground sm:text-lg">{intro}</p>}
    </div>
  );
}

export default async function AboutPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const chrome = await getStorefrontChromeData(resolved.tenant.tenantId);
  const storeName = chrome.tenantName || "our store";
  const about = await getAboutContent(storeName);
  if (!about) notFound();
  const { story, mission, values, team, trust, cta } = about;

  const ld = {
    "@context": "https://schema.org",
    "@type": "AboutPage",
    name: story.title,
    ...(story.intro ? { description: story.intro } : {}),
    about: { "@type": "Organization", name: storeName },
  };

  return (
    <div className="min-h-svh bg-background pb-24 pt-28">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <PageBanner eyebrow="About us" title={story.title} intro={story.intro || undefined} />

      <Container>
        {/* Story */}
        <section aria-labelledby="about-story" className="grid items-center gap-10 py-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
          <Reveal>
            <h2 id="about-story" className="sr-only">Our story</h2>
            <SafeMarkdown text={story.body} className="max-w-prose text-lg leading-relaxed text-foreground" />
          </Reveal>
          {story.imageUrl && (
            <Reveal delay={0.1}>
              <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] bg-muted shadow-[0_30px_70px_-34px_rgba(17,59,19,0.55)] ring-1 ring-black/5">
                <SafeImg src={story.imageUrl} alt={story.imageAlt ?? ""} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" fallback={<div className="absolute inset-0 bg-muted" />} />
              </div>
            </Reveal>
          )}
        </section>

        {/* Mission */}
        {mission && (
          <Reveal>
            <section aria-labelledby="about-mission" className="my-14 overflow-hidden rounded-[2rem] bg-primary-glass px-6 py-12 text-center text-white sm:px-14 sm:py-16">
              <Quote className="mx-auto size-9 text-white" aria-hidden="true" />
              {mission.heading && <h2 id="about-mission" className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">{mission.heading}</h2>}
              {mission.line && <p className="mx-auto mt-3 max-w-2xl text-lg text-white">{mission.line}</p>}
              {mission.body && <SafeMarkdown text={mission.body} className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-white [&_a]:text-white" />}
            </section>
          </Reveal>
        )}

        {/* Values */}
        {values && (
          <section aria-label="Our values" className="my-16">
            <Reveal><SectionHead heading={values.heading} intro={values.intro} /></Reveal>
            <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {values.items.map((v, i) => {
                const Icon = getSectionIcon(v.icon, BadgeCheck);
                return (
                  <li key={i}>
                    <Reveal delay={Math.min(i, 5) * 0.05} className="h-full">
                      <div className="group h-full rounded-2xl border bg-card p-6 shadow-sm transition-[box-shadow,translate] duration-300 ease-out hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                        <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary-ink transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground motion-reduce:transition-none"><Icon className="size-6" aria-hidden="true" /></span>
                        <h3 className="mt-4 text-lg font-bold">{v.title}</h3>
                        {v.description && <p className="mt-1.5 text-muted-foreground">{v.description}</p>}
                      </div>
                    </Reveal>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Team */}
        {team && (
          <section aria-label="Our team" className="my-16">
            <Reveal><SectionHead heading={team.heading} intro={team.intro} /></Reveal>
            <ul className="m-0 flex list-none flex-wrap justify-center gap-5 p-0">
              {team.members.map((m, i) => (
                <li key={i} className="w-full sm:w-64">
                  <Reveal delay={Math.min(i, 7) * 0.05} className="h-full">
                    <div className="flex h-full flex-col items-center rounded-2xl border bg-card p-5 text-center shadow-sm transition-[box-shadow,translate] duration-300 ease-out hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                      <span className="flex size-24 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground ring-4 ring-primary/10">
                        {m.photo ? (
                          <SafeImg src={m.photo} alt="" loading="lazy" decoding="async" width={96} height={96} className="size-24 object-cover" fallback={<User className="size-10" aria-hidden="true" />} />
                        ) : (
                          <User className="size-10" aria-hidden="true" />
                        )}
                      </span>
                      <h3 className="mt-4 text-lg font-bold">{m.name}</h3>
                      {m.role && <p className="text-sm font-medium text-primary-ink">{m.role}</p>}
                      {m.bio && <p className="mt-2 text-sm text-muted-foreground">{m.bio}</p>}
                    </div>
                  </Reveal>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Trust */}
        {trust && (
          <section aria-label="Certifications and trust" className="my-16">
            <Reveal><SectionHead heading={trust.heading} intro={trust.intro} /></Reveal>
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {trust.badges.map((b, i) => {
                const Icon = getSectionIcon(b.icon, BadgeCheck);
                return (
                  <li key={i}>
                    <Reveal delay={Math.min(i, 5) * 0.05} className="h-full">
                      <div className={`flex h-full items-start gap-3 rounded-2xl border bg-card p-4 transition-[box-shadow,translate] duration-300 ease-out hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0`}>
                        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-ink"><Icon className="size-5" aria-hidden="true" /></span>
                        <div>
                          <p className="font-bold leading-tight">{b.title}</p>
                          {b.description && <p className="mt-1 text-sm text-muted-foreground">{b.description}</p>}
                        </div>
                      </div>
                    </Reveal>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* CTA */}
        {cta && (
          <Reveal>
            <section aria-label="Contact" className="my-16 flex flex-col items-center gap-4 rounded-[2rem] border bg-card px-6 py-12 text-center shadow-sm">
              <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{cta.heading}</h2>
              {cta.line && <p className="max-w-xl text-muted-foreground">{cta.line}</p>}
              <Link href="/#contact" className={`mt-2 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-8 text-base font-semibold text-primary-foreground shadow-md transition-[scale,box-shadow] duration-300 ease-out hover:scale-[1.03] hover:shadow-lg active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:scale-100 ${FOCUS_RING}`}>
                {cta.buttonLabel}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </section>
          </Reveal>
        )}
      </Container>
    </div>
  );
}

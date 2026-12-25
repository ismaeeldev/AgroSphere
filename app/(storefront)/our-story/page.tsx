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
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { BlockSlot } from "@/components/storefront/edit/BlockSlot";
import { SlotBlocks } from "@/components/storefront/edit/SlotBlocks";
import { EditModeBridgeLoader } from "@/components/storefront/edit/EditModeBridgeLoader";
import { EditableText, EditableImage, EditableLink, EditableItem } from "@/components/storefront/edit/Editable";

// SF3: the tenant-editable About page (CMS pageKey "about"). Server Component: copy comes from the tenant's own published (or, with a
// preview token, draft) SectionContent rows. Sections that are empty are simply omitted. All tenant text is rendered through React
// (escaped) or the safe Markdown subset; photos are the tenant's own Cloudinary uploads (validated on save and again on read).

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function SectionHead({ heading, intro, edit }: { heading: string; intro?: string; edit?: SectionEdit }) {
  if (!heading && !intro) return null;
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center">
      {heading && <EditableText as="h2" edit={edit} field="headline" className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">{heading}</EditableText>}
      {intro && <EditableText as="p" edit={edit} field="subheadline" className="mt-3 text-base text-muted-foreground sm:text-lg">{intro}</EditableText>}
    </div>
  );
}

export default async function AboutPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const editMode = await isEditModeFor(resolved.tenant.tenantId); // 17.3 step 3: once per request; false for every visitor => no edit markup
  const chrome = await getStorefrontChromeData(resolved.tenant.tenantId);
  const storeName = chrome.tenantName || "our store";
  const about = await getAboutContent(storeName);
  if (!about) notFound();
  const { story, mission, values, team, trust, cta, layout } = about;
  const tenantId = resolved.tenant.tenantId;

  // Edit mode only: registry-derived attribute maps (undefined for visitors). Item positions carry the STORED index (`src`), the display list may skip blank items.
  const E = (key: string, listIndex?: Record<string, readonly number[]>) => (editMode ? buildSectionEdit("about", key, {}, listIndex) : undefined);
  const eStory = E("story");
  const eMission = E("mission");
  const eValues = E("values", values ? { items: values.items.map((x) => x.src) } : undefined);
  const eTeam = E("team", team ? { members: team.members.map((x) => x.src) } : undefined);
  const eTrust = E("trust", trust ? { badges: trust.badges.map((x) => x.src) } : undefined);
  const eCta = E("cta");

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
      {editMode && <EditModeBridgeLoader pageKey="about" buildId={process.env.NEXT_PUBLIC_BUILD_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"} />}
      <EditableBlock edit={eStory} deviceVisibility={layout.story?.deviceVisibility}>
        <PageBanner eyebrow="About us" title={story.title} intro={story.intro || undefined} titleAttrs={attrsFor(eStory, "headline")} introAttrs={attrsFor(eStory, "subheadline")} />
      </EditableBlock>

      <Container>
        {/* Story */}
        <EditableBlock edit={eStory} style={layout.story?.style} deviceVisibility={layout.story?.deviceVisibility} tenantId={tenantId}>
        <section aria-labelledby="about-story" className="grid items-center gap-10 py-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
          <Reveal>
            <h2 id="about-story" className="sr-only">Our story</h2>
            <SafeMarkdown text={story.body} className="max-w-prose text-lg leading-relaxed text-foreground" attrs={attrsFor(eStory, "body")} />
          </Reveal>
          {story.imageUrl && (
            <Reveal delay={0.1}>
              <EditableImage as="div" edit={eStory} field="image" className="relative aspect-[4/3] overflow-hidden rounded-[2rem] bg-muted shadow-[0_30px_70px_-34px_rgba(17,59,19,0.55)] ring-1 ring-black/5">
                <SafeImg src={story.imageUrl} alt={story.imageAlt ?? ""} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" fallback={<div className="absolute inset-0 bg-muted" />} />
              </EditableImage>
            </Reveal>
          )}
        </section>
        </EditableBlock>

        {/* Mission */}
        {mission && (
          <EditableBlock edit={eMission} style={layout.mission?.style} deviceVisibility={layout.mission?.deviceVisibility} tenantId={tenantId}>
          <Reveal>
            <section aria-labelledby="about-mission" className="my-14 overflow-hidden rounded-[2rem] bg-primary-glass px-6 py-12 text-center text-white sm:px-14 sm:py-16">
              <Quote className="mx-auto size-9 text-white" aria-hidden="true" />
              {mission.heading && <EditableText as="h2" edit={eMission} field="headline" id="about-mission" className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">{mission.heading}</EditableText>}
              {mission.line && <EditableText as="p" edit={eMission} field="subheadline" className="mx-auto mt-3 max-w-2xl text-lg text-white">{mission.line}</EditableText>}
              {mission.body && <SafeMarkdown text={mission.body} className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-white [&_a]:text-white" attrs={attrsFor(eMission, "body")} />}
            </section>
          </Reveal>
          </EditableBlock>
        )}

        {/* Values */}
        {values && (
          <EditableBlock edit={eValues} style={layout.values?.style} deviceVisibility={layout.values?.deviceVisibility} tenantId={tenantId}>
          <section aria-label="Our values" className="my-16">
            <Reveal><SectionHead heading={values.heading} intro={values.intro} edit={eValues} /></Reveal>
            <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {values.items.map((v, i) => {
                const Icon = getSectionIcon(v.icon, BadgeCheck);
                return (
                  <EditableItem as="li" edit={eValues} field={`item:items:${i}`} key={i}>
                    <Reveal delay={Math.min(i, 5) * 0.05} className="h-full">
                      <div className="group h-full rounded-2xl border bg-card p-6 shadow-sm transition-[box-shadow,translate] duration-300 ease-out hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                        <EditableText edit={eValues} field={`list:items:${i}:icon`} className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary-ink transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground motion-reduce:transition-none"><Icon className="size-6" aria-hidden="true" /></EditableText>
                        <EditableText as="h3" edit={eValues} field={`list:items:${i}:title`} className="mt-4 text-lg font-bold">{v.title}</EditableText>
                        {v.description && <EditableText as="p" edit={eValues} field={`list:items:${i}:description`} className="mt-1.5 text-muted-foreground">{v.description}</EditableText>}
                      </div>
                    </Reveal>
                  </EditableItem>
                );
              })}
            </ul>
          </section>
          </EditableBlock>
        )}

        {/* Team */}
        {team && (
          <EditableBlock edit={eTeam} style={layout.team?.style} deviceVisibility={layout.team?.deviceVisibility} tenantId={tenantId}>
          <section aria-label="Our team" className="my-16">
            <Reveal><SectionHead heading={team.heading} intro={team.intro} edit={eTeam} /></Reveal>
            <ul className="m-0 flex list-none flex-wrap justify-center gap-5 p-0">
              {team.members.map((m, i) => (
                <EditableItem as="li" edit={eTeam} field={`item:members:${i}`} key={i} className="w-full sm:w-64">
                  <Reveal delay={Math.min(i, 7) * 0.05} className="h-full">
                    <div className="flex h-full flex-col items-center rounded-2xl border bg-card p-5 text-center shadow-sm transition-[box-shadow,translate] duration-300 ease-out hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                      <EditableImage edit={eTeam} field={`list:members:${i}:photo`} className="flex size-24 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground ring-4 ring-primary/10">
                        {m.photo ? (
                          <SafeImg src={m.photo} alt="" loading="lazy" decoding="async" width={96} height={96} className="size-24 object-cover" fallback={<User className="size-10" aria-hidden="true" />} />
                        ) : (
                          <User className="size-10" aria-hidden="true" />
                        )}
                      </EditableImage>
                      <EditableText as="h3" edit={eTeam} field={`list:members:${i}:name`} className="mt-4 text-lg font-bold">{m.name}</EditableText>
                      {m.role && <EditableText as="p" edit={eTeam} field={`list:members:${i}:role`} className="text-sm font-medium text-primary-ink">{m.role}</EditableText>}
                      {m.bio && <EditableText as="p" edit={eTeam} field={`list:members:${i}:bio`} className="mt-2 text-sm text-muted-foreground">{m.bio}</EditableText>}
                    </div>
                  </Reveal>
                </EditableItem>
              ))}
            </ul>
          </section>
          </EditableBlock>
        )}

        {/* Trust */}
        {trust && (
          <EditableBlock edit={eTrust} style={layout.trust?.style} deviceVisibility={layout.trust?.deviceVisibility} tenantId={tenantId}>
          <section aria-label="Certifications and trust" className="my-16">
            <Reveal><SectionHead heading={trust.heading} intro={trust.intro} edit={eTrust} /></Reveal>
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {trust.badges.map((b, i) => {
                const Icon = getSectionIcon(b.icon, BadgeCheck);
                return (
                  <EditableItem as="li" edit={eTrust} field={`item:badges:${i}`} key={i}>
                    <Reveal delay={Math.min(i, 5) * 0.05} className="h-full">
                      <div className={`flex h-full items-start gap-3 rounded-2xl border bg-card p-4 transition-[box-shadow,translate] duration-300 ease-out hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0`}>
                        <EditableText edit={eTrust} field={`list:badges:${i}:icon`} className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-ink"><Icon className="size-5" aria-hidden="true" /></EditableText>
                        <div>
                          <EditableText as="p" edit={eTrust} field={`list:badges:${i}:title`} className="font-bold leading-tight">{b.title}</EditableText>
                          {b.description && <EditableText as="p" edit={eTrust} field={`list:badges:${i}:description`} className="mt-1 text-sm text-muted-foreground">{b.description}</EditableText>}
                        </div>
                      </div>
                    </Reveal>
                  </EditableItem>
                );
              })}
            </ul>
          </section>
          </EditableBlock>
        )}

        {/* CTA */}
        {cta && (
          <EditableBlock edit={eCta} style={layout.cta?.style} deviceVisibility={layout.cta?.deviceVisibility} tenantId={tenantId}>
          <Reveal>
            <section aria-label="Contact" className="my-16 flex flex-col items-center gap-4 rounded-[2rem] border bg-card px-6 py-12 text-center shadow-sm">
              <EditableText as="h2" edit={eCta} field="headline" className="text-3xl font-extrabold tracking-tight sm:text-4xl">{cta.heading}</EditableText>
              {cta.line && <EditableText as="p" edit={eCta} field="subheadline" className="max-w-xl text-muted-foreground">{cta.line}</EditableText>}
              <EditableLink as={Link} edit={eCta} field="buttonLabel" href="/#contact" className={`mt-2 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-8 text-base font-semibold text-primary-foreground shadow-md transition-[scale,box-shadow] duration-300 ease-out hover:scale-[1.03] hover:shadow-lg active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:scale-100 ${FOCUS_RING}`}>
                {cta.buttonLabel}
                <ArrowRight className="size-4" aria-hidden="true" />
              </EditableLink>
            </section>
          </Reveal>
          </EditableBlock>
        )}
        {/* B3 (17.17 s2.7): owner-added blocks of the "main" slot after the core sections; nothing is rendered for a visitor when there are none. */}
        <BlockSlot slot="main" editMode={editMode}><SlotBlocks pageKey="about" slot="main" tenantId={tenantId} editMode={editMode} /></BlockSlot>
      </Container>
    </div>
  );
}

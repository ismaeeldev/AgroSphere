import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";
import Link from "next/link";
import { Shield, CreditCard, Database, ScrollText, Bot, ArrowRight, type LucideIcon } from "lucide-react";
import { getPageSections } from "@/lib/marketing-content";
import { Eyebrow } from "@/components/marketing/ui";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { FinalCta } from "@/components/marketing/FinalCta";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { SecurityPillarCard } from "@/components/marketing/SecurityPillarCard";

// Exact icon-per-pillar assignment per 4.8's UI Reference — do not substitute a different icon
// across implementations. "Learn more" link targets are locked per the spec, not CMS-editable:
// two pillars (Data Isolation, AI Transparency) deliberately have no link at all, since SRS 1.8
// wants plain language here, not a path toward jargon or a page that doesn't exist yet.
export const metadata: Metadata = withSeo("/security", {
  title: "Security & Trust",
  description: "How AgroSphere isolates tenant data, protects accounts and handles AI and payments safely.",
});

const PILLAR_META: Record<string, { icon: LucideIcon; learnMore?: { href: string; label: string } }> = {
  "data-isolation": { icon: Shield },
  payments: { icon: CreditCard, learnMore: { href: "/pricing#faq", label: "Learn more" } },
  "backups-uptime": {
    icon: Database,
    // Link only when a real status page is configured (NEXT_PUBLIC_STATUS_PAGE_URL); no dead "#status-tbd" anchor.
    learnMore: process.env.NEXT_PUBLIC_STATUS_PAGE_URL ? { href: process.env.NEXT_PUBLIC_STATUS_PAGE_URL, label: "View status page" } : undefined,
  },
  compliance: { icon: ScrollText },
  "ai-transparency": { icon: Bot },
};

export default async function SecurityPage() {
  const sections = await getPageSections("security");

  return (
    <>
    <div className="pt-28 pb-24 sm:pt-36">
      <Container>
        <div className="mx-auto max-w-3xl mk-rise mk-rise-1 text-center">
          <Eyebrow>Security</Eyebrow>
          <h1 className="font-display mt-4 text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">Security &amp; Trust</h1>
          <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-xl">
            Real answers to the questions you&apos;d actually ask before trusting us with your business.
          </p>
        </div>

        {sections.length === 0 ? (
          <div className="mt-12">
            <EmptyState icon={Shield} title="Security & Trust content is not available yet" />
          </div>
        ) : (
          <div className="mx-auto mt-16 grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-12">
            {sections.map((section, i) => {
              const meta = PILLAR_META[section.sectionKey];
              return (
                <SecurityPillarCard
                  key={section.id}
                  icon={
                    meta ? (
                      <meta.icon className="size-6 text-primary-ink" aria-hidden="true" />
                    ) : (
                      <Shield className="size-6 text-primary-ink" aria-hidden="true" />
                    )
                  }
                  index={i}
                  className={["md:col-span-7", "md:col-span-5", "md:col-span-5", "md:col-span-7"][i] ?? "md:col-span-12"}
                >
                  <h2 className="font-display mt-4 text-2xl font-semibold tracking-[-0.005em] text-foreground">{section.headline}</h2>
                  <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                    {section.body}
                  </p>
                  {section.sectionKey === "compliance" ? (
                    <p className="mt-4 text-sm text-muted-foreground">
                      See our{" "}
                      <Link href="/terms" className="font-medium text-primary-ink underline-offset-4 hover:underline">
                        Terms
                      </Link>
                      ,{" "}
                      <Link href="/privacy" className="font-medium text-primary-ink underline-offset-4 hover:underline">
                        Privacy Policy
                      </Link>
                      , and{" "}
                      <Link href="/dpa" className="font-medium text-primary-ink underline-offset-4 hover:underline">
                        DPA
                      </Link>{" "}
                      for the full legal text.
                    </p>
                  ) : (
                    meta?.learnMore && (
                      <Link
                        href={meta.learnMore.href}
                        aria-label={`${meta.learnMore.label}: ${section.headline}`}
                        className="group mt-4 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary-ink underline-offset-4 hover:underline"
                      >
                        {meta.learnMore.label}
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1" aria-hidden="true" />
                      </Link>
                    )
                  )}
                </SecurityPillarCard>
              );
            })}
          </div>
        )}
      </Container>
    </div>
    <FinalCta demoUrl={tenantStoreUrl("demo")} />
    </>
  );
}

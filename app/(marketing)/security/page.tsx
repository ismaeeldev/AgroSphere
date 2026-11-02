import Link from "next/link";
import { Shield, CreditCard, Database, ScrollText, Bot, ArrowRight, type LucideIcon } from "lucide-react";
import { getPageSections } from "@/lib/marketing-content";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { SecurityPillarCard } from "@/components/marketing/SecurityPillarCard";

// Exact icon-per-pillar assignment per 4.8's UI Reference — do not substitute a different icon
// across implementations. "Learn more" link targets are locked per the spec, not CMS-editable:
// two pillars (Data Isolation, AI Transparency) deliberately have no link at all, since SRS 1.8
// wants plain language here, not a path toward jargon or a page that doesn't exist yet.
const PILLAR_META: Record<string, { icon: LucideIcon; learnMore?: { href: string; label: string } }> = {
  "data-isolation": { icon: Shield },
  payments: { icon: CreditCard, learnMore: { href: "/pricing#faq", label: "Learn more" } },
  "backups-uptime": {
    icon: Database,
    // Same placeholder-href fallback convention Module 4.1's footer uses — no real status-page
    // provider URL exists yet (Module 0.13 never provisioned one).
    learnMore: { href: "#status-tbd", label: "View status page" },
  },
  compliance: { icon: ScrollText },
  "ai-transparency": { icon: Bot },
};

export default async function SecurityPage() {
  const sections = await getPageSections("security");

  return (
    <div className="pt-28 pb-16">
      <Container>
        <div className="mx-auto max-w-2xl animate-in fade-in slide-in-from-bottom-2 text-center duration-700">
          <h1 className="font-heading text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl text-foreground">Security &amp; Trust</h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
            Real answers to the questions you&apos;d actually ask before trusting us with your business.
          </p>
        </div>

        {sections.length === 0 ? (
          <div className="mt-12">
            <EmptyState icon={Shield} title="Security & Trust content is not yet available" />
          </div>
        ) : (
          <div className="mx-auto mt-12 grid max-w-5xl grid-cols-1 gap-8 md:grid-cols-2">
            {sections.map((section, i) => {
              const meta = PILLAR_META[section.sectionKey];
              const isLast = i === sections.length - 1;
              return (
                <SecurityPillarCard
                  key={section.id}
                  icon={
                    meta ? (
                      <meta.icon className="size-6 text-secondary" />
                    ) : (
                      <Shield className="size-6 text-secondary" />
                    )
                  }
                  fullWidth={isLast}
                >
                  <h2 className="font-heading mt-4 text-xl font-bold tracking-tight text-foreground">{section.headline}</h2>
                  <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                    {section.body}
                  </p>
                  {section.sectionKey === "compliance" ? (
                    <p className="mt-4 text-sm text-muted-foreground">
                      See our{" "}
                      <Link href="/terms" className="font-medium text-secondary hover:underline">
                        Terms
                      </Link>
                      ,{" "}
                      <Link href="/privacy" className="font-medium text-secondary hover:underline">
                        Privacy Policy
                      </Link>
                      , and{" "}
                      <Link href="/dpa" className="font-medium text-secondary hover:underline">
                        DPA
                      </Link>{" "}
                      for the full legal text.
                    </p>
                  ) : (
                    meta?.learnMore && (
                      <Link
                        href={meta.learnMore.href}
                        className="group mt-4 inline-flex items-center gap-1 text-sm font-medium text-secondary hover:underline"
                      >
                        {meta.learnMore.label}
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1" />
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
  );
}

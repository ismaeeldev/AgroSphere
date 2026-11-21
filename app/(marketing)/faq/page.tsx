import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { FaqAccordion } from "@/components/marketing/FaqAccordion";
import { Eyebrow } from "@/components/marketing/ui";
import { Reveal } from "@/components/marketing/motion";
import { JsonLd } from "@/components/marketing/JsonLd";
import { FinalCta } from "@/components/marketing/FinalCta";
import { FAQ_GROUPS } from "@/lib/marketing-faq";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { withSeo } from "@/lib/seo/marketing-meta";

export const metadata: Metadata = withSeo("/faq", {
  title: "FAQ",
  description: "Answers about AgroSphere: pricing and Stripe fees, AI crop diagnosis, setup, data security and legal terms.",
});

export default function FaqPage() {
  const ld = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_GROUPS.flatMap((g) => g.items).map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
  };
  return (
    <>
      <JsonLd data={ld} />
      <div className="pb-24 pt-28 sm:pt-32">
        <Container>
          <div className="mx-auto flex max-w-3xl mk-rise mk-rise-1 flex-col items-center gap-4 text-center">
            <Eyebrow>FAQ</Eyebrow>
            <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">Questions, answered</h1>
            <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">
              Straight answers about the platform, pricing and data. Not here?{" "}
              <Link href="/contact" className="font-medium text-primary-ink underline-offset-4 hover:underline">Ask us directly</Link>.
            </p>
          </div>

          <div className="mx-auto mt-16 grid max-w-5xl gap-14">
            {FAQ_GROUPS.map((g) => (
              <Reveal key={g.id} className="grid gap-6 lg:grid-cols-[0.6fr_1.4fr] lg:gap-14">
                <h2 id={g.id} className="scroll-mt-28 font-display text-2xl font-semibold tracking-[-0.015em] text-foreground sm:text-3xl">{g.title}</h2>
                <FaqAccordion
                  className="self-start rounded-2xl bg-card px-6 ring-1 ring-foreground/10"
                  items={g.items.map((item) => ({ id: item.q, question: item.q, answer: item.a }))}
                />
              </Reveal>
            ))}
          </div>
        </Container>
      </div>
      <FinalCta demoUrl={tenantStoreUrl("demo")} />
    </>
  );
}

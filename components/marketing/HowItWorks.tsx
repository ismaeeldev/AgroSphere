import { Container } from "@/components/shared/Container";
import { SectionHeading } from "@/components/marketing/ui";
import { rootDomain } from "@/lib/tenant-host";
import { HowSteps } from "@/components/marketing/HowSteps";

// Three honest steps that mirror the real onboarding flow (application wizard -> platform review -> owner invite, Stripe connect, first products).
// Scroll-linked storytelling (HowSteps, a small client island): the rail fills with scroll progress and the steps light up in order. No scroll hijack or
// pinning; without JS or with reduced motion every step is simply visible.
const STEPS = [
  { n: "01", title: "Apply", body: "Tell us about your company, choose your store address and pick a plan. It takes a few minutes and your progress is saved as you go." },
  { n: "02", title: "We review", body: "The AgroSphere team checks every application so farmers only ever see legitimate crop-protection businesses." },
  { n: "03", title: "Launch", body: "You receive your owner invite, connect Stripe for payouts and add your first products. Your storefront is live on your own subdomain." },
];

export function HowItWorks() {
  return (
    <section className="relative isolate overflow-x-clip bg-primary-glass py-20 text-primary-foreground lg:py-28" aria-labelledby="how-title">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 -z-10 size-[28rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--secondary)_24%,transparent),transparent)]" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-24 -z-10 size-[28rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--accent)_14%,transparent),transparent)]" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-agriculture-pattern opacity-[0.07] [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
      <Container>
        <SectionHeading tone="dark" eyebrow="How it works" title={<span id="how-title">From application to first order</span>} />
        <HowSteps steps={STEPS} domain={rootDomain()} />
      </Container>
    </section>
  );
}

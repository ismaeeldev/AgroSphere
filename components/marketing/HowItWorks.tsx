import { Check, Lock, ShieldCheck } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { SectionHeading } from "@/components/marketing/ui";
import { rootDomain } from "@/lib/tenant-host";

// Three honest steps that mirror the real onboarding flow (application wizard -> platform review -> owner invite, Stripe connect, first products).
// Scroll-driven storytelling with CSS scroll timelines (animation-timeline: view(), see landing.css): the rail fills and each card rises as
// it enters. No scroll hijack or pinning; without support (or with reduced motion) the cards are simply visible. Server component, no JS.
const STEPS = [
  { n: "01", title: "Apply", body: "Tell us about your company, choose your store address and pick a plan. It takes a few minutes and your progress is saved as you go." },
  { n: "02", title: "We review", body: "The AgroSphere team checks every application so farmers only ever see legitimate crop-protection businesses." },
  { n: "03", title: "Launch", body: "You receive your owner invite, connect Stripe for payouts and add your first products. Your storefront is live on your own subdomain." },
];

function StepArt({ i }: { i: number }) {
  const line = "h-1.5 rounded-full bg-white/25";
  return (
    <div aria-hidden="true" className="h-24 rounded-xl bg-black/15 p-3 ring-1 ring-white/10">
      {i === 0 && (
        <div className="grid gap-2">
          <div className="flex items-center gap-2"><span className="w-12 text-[11px] text-white/60">Company</span><span className="h-5 flex-1 rounded bg-white/15 px-2 text-[11px] leading-5 text-white/90">Highland Agro</span></div>
          <div className="flex items-center gap-2"><span className="w-12 text-[11px] text-white/60">Address</span><span className="h-5 flex-1 truncate rounded bg-white/15 px-2 text-[11px] leading-5 text-white/90">highland.{rootDomain()}</span></div>
          <div className="flex items-center gap-2"><span className="w-12 text-[11px] text-white/60">Plan</span><span className="h-5 flex-1 rounded bg-secondary/40 px-2 text-[11px] leading-5 text-white">Standard</span></div>
        </div>
      )}
      {i === 1 && (
        <div className="grid gap-2">
          {["Business details", "Store address", "Crop-protection focus"].map((x) => (
            <div key={x} className="flex items-center gap-2 text-[11px] text-white/85"><span className="flex size-4 items-center justify-center rounded-full bg-secondary/60 text-white"><Check className="size-2.5" strokeWidth={3.5} /></span>{x}</div>
          ))}
        </div>
      )}
      {i === 2 && (
        <div className="grid gap-2">
          <div className="flex items-center gap-2 rounded bg-white/10 px-2 py-1 text-[11px] text-white/90"><Lock className="size-3" />https://highland.{rootDomain()}</div>
          <div className="flex items-center gap-2 text-[11px] text-white/85"><ShieldCheck className="size-3.5 text-secondary" />Stripe connected</div>
          <div className="flex gap-1.5"><span className={`${line} w-1/3`} /><span className={`${line} w-1/4`} /></div>
        </div>
      )}
    </div>
  );
}

export function HowItWorks() {
  return (
    <section className="relative isolate overflow-x-clip bg-primary-glass py-20 text-primary-foreground lg:py-28" aria-labelledby="how-title">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 -z-10 size-[28rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--secondary)_24%,transparent),transparent)]" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-24 -z-10 size-[28rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--accent)_14%,transparent),transparent)]" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-agriculture-pattern opacity-[0.07] [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
      <Container>
        <SectionHeading tone="dark" eyebrow="How it works" title={<span id="how-title">From application to first order</span>} />
        <div className="mx-auto mt-14 hidden h-1 max-w-5xl overflow-hidden rounded-full bg-white/10 md:block" aria-hidden="true">
          <div className="lp-story-rail h-full rounded-full bg-gradient-to-r from-secondary to-white/80" />
        </div>
        <ol className="mx-auto mt-6 grid max-w-5xl gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.n} className="lp-story-card flex flex-col gap-3 rounded-3xl bg-white/[0.07] p-7 ring-1 ring-white/15 sm:p-8">
              <span className="font-display text-5xl font-semibold leading-none text-secondary">{s.n}</span>
              <h3 className="font-display text-2xl font-semibold tracking-[-0.005em] text-primary-foreground">{s.title}</h3>
              <p className="text-sm leading-relaxed text-primary-foreground/80">{s.body}</p>
              <div className="mt-2"><StepArt i={i} /></div>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

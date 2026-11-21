import { Container } from "@/components/shared/Container";
import { SectionHeading } from "@/components/marketing/ui";
import { Reveal } from "@/components/marketing/motion";
import { AdvisorWidget, FlowWidget, PayoutsWidget, StorefrontsWidget } from "@/components/marketing/landing/BentoWidgets";
import { DoseCalculator } from "@/components/marketing/landing/DoseCalculator";
import { LiveBentoRoot } from "@/components/marketing/landing/LiveBentoRoot";
import { cn } from "@/lib/utils";

// "Made for crop protection": a bento of live mini-widgets (animated SVG in the brand palette + one working dose calculator)
// instead of an image grid. All figures are sample data. Cards have fixed widget heights so nothing shifts.
function Card({ title, body, plan, span, children, delay }: { title: string; body: string; plan?: string; span: string; children: React.ReactNode; delay: 1 | 2 | 3 | 4 | 5 }) {
  return (
    <Reveal delay={delay} className={cn("h-full", span)}>
      <article className="mk-card @container flex h-full flex-col overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/10">
        <div className="relative min-h-48 flex-1 bg-gradient-to-br from-secondary/[0.12] via-card to-accent/[0.10] p-5 sm:p-6">{children}</div>
        <div className="border-t border-border/60 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-xl font-semibold leading-snug tracking-[-0.005em] text-foreground">{title}</h3>
            {plan && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wider text-foreground/70">{plan}</span>}
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
        </div>
      </article>
    </Reveal>
  );
}

const ALSO = [
  { label: "Cohort retention and lifetime value", plan: "Business" },
  { label: "Full diagnosis audit log", plan: "Business" },
  { label: "Verified field officers on a map", plan: "Standard+" },
];

export function CapabilityBento() {
  return (
    <section className="relative bg-muted/30 py-20 lg:py-28" aria-labelledby="bento-title">
      <Container>
        <SectionHeading
          eyebrow="Made for crop protection"
          title={<span id="bento-title">The parts a generic shop builder never gets right</span>}
          intro="Dosage, diagnosis, stock and payouts are first-class features here, not plugins. Everything below runs on sample data, and the dose calculator is live: try it."
        />
        <LiveBentoRoot className="mt-12">
          <div className="grid gap-5 lg:grid-cols-6">
            <Card delay={1} span="lg:col-span-3" title="Precision dose calculator" body="Product, field area and infestation level in; an exact dose, pack count and cost out. You set the base rates and multipliers.">
              <DoseCalculator />
            </Card>
            <Card delay={2} span="lg:col-span-3" title="A storefront in your colours" body="Your brand, catalogue and subdomain. Every store is isolated from every other store on the platform.">
              <StorefrontsWidget />
            </Card>
            <Card delay={3} span="lg:col-span-2" title="AI that knows when to stop" body="Diagnosis matched to your own products, with a fallback to your field officers when confidence is low.">
              <AdvisorWidget />
            </Card>
            <Card delay={4} span="lg:col-span-2" title="Stock that moves with orders" body="Every paid order updates inventory, and low-stock alerts fire at the reorder point you choose.">
              <FlowWidget />
            </Card>
            <Card delay={5} span="lg:col-span-2" title="Payouts you can reconcile" body="Paid orders, refunds netted out and Stripe payouts in one place. Stripe's fee is passed at cost; AgroSphere takes no commission on sales.">
              <PayoutsWidget />
            </Card>
          </div>
        </LiveBentoRoot>
        <ul className="mt-8 flex flex-wrap items-center justify-center gap-2.5" aria-label="Also included">
          {ALSO.map((a) => (
            <li key={a.label} className="flex items-center gap-2 rounded-full border border-border/80 bg-card px-4 py-2 text-sm text-foreground/85">
              {a.label}
              <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-foreground/70">{a.plan}</span>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

import { BadgeDollarSign, CalendarClock, CreditCard, History, ShieldCheck } from "lucide-react";
import { Container } from "@/components/shared/Container";

// Truthful proof only: product and billing facts that are true of the platform (see lib/plans.ts, docs/STRIPE-FEE-PASSTHROUGH.md).
// No customers, logos, testimonials or usage numbers are claimed anywhere on this strip.
const FACTS = [
  { Icon: BadgeDollarSign, title: "No commission on sales", body: "Your income stays yours" },
  { Icon: CreditCard, title: "Stripe payouts", body: "Processing fee passed at cost" },
  { Icon: CalendarClock, title: "Month-to-month", body: "Cancel any time" },
  { Icon: History, title: "Diagnosis audit trail", body: "Every AI answer is logged" },
  { Icon: ShieldCheck, title: "Isolated stores", body: "Each tenant's data is separate" },
];

export function ProofFacts() {
  return (
    <section aria-label="Platform facts" className="border-y border-border/60 bg-card/40">
      <Container>
        <ul className="grid grid-cols-1 gap-x-6 gap-y-1 py-3 sm:grid-cols-2 lg:grid-cols-5 lg:py-5">
          {FACTS.map(({ Icon, title, body }) => (
            <li key={title} className="flex min-h-11 items-center gap-3 py-1.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-primary-ink"><Icon className="size-4.5" aria-hidden="true" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-tight text-foreground">{title}</span>
                <span className="block text-xs leading-snug text-muted-foreground">{body}</span>
              </span>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

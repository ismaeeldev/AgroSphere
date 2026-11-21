import Link from "next/link";
import { CalendarClock, Mail, MapPin, Phone, ShoppingBag } from "lucide-react";
import type { SupportContact } from "@/lib/checkout/readiness";

// SF2: the friendly, branded state shown when the store has not finished connecting its payment account
// (Tenant.stripeOnboardingComplete = false) or the demo store is locked out of live payments. It is a calm
// explanation with a way forward (contact the store, keep browsing, the cart is safe) — never a red error.
// Copy never mentions fees, Stripe onboarding or any platform internals: the farmer only needs to know what to do next.

const ACTION =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border bg-background px-4 text-sm font-semibold outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function PaymentsPausedNotice({
  storeName,
  support,
  nearbyHelp = false,
  compact = false,
}: {
  storeName: string;
  support: SupportContact;
  /** The Nearby Help page exists on this plan (Standard and up). */
  nearbyHelp?: boolean;
  compact?: boolean;
}) {
  const hasContact = Boolean(support.phone || support.email);
  return (
    <section
      aria-labelledby="payments-paused-heading"
      data-testid="payments-paused"
      className="rounded-2xl border border-primary/25 bg-card p-5 text-card-foreground shadow-sm sm:p-6"
    >
      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-ink" aria-hidden="true">
          <CalendarClock className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="payments-paused-heading" className="text-base font-semibold sm:text-lg">
            This store is not accepting online payments yet
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {storeName} is still setting up secure card payments. Your cart is saved, so nothing is lost.
            {hasContact ? " You can order directly with the store in the meantime:" : " Please check back soon, or reach the store through its Contact page."}
          </p>
          {hasContact && !compact && support.hours && <p className="mt-1 text-xs text-muted-foreground">Hours: {support.hours}</p>}
          <div className="mt-4 flex flex-wrap gap-2.5">
            {support.phone && (
              <a href={`tel:${support.phone.replace(/[^+\d]/g, "")}`} className={ACTION}>
                <Phone className="size-4" aria-hidden="true" />
                Call {support.phone}
              </a>
            )}
            {support.email && (
              <a href={`mailto:${support.email}?subject=${encodeURIComponent("Order enquiry")}`} className={ACTION}>
                <Mail className="size-4" aria-hidden="true" />
                Email the store
              </a>
            )}
            {nearbyHelp && !compact && (
              <Link href="/nearby-help" className={ACTION}>
                <MapPin className="size-4" aria-hidden="true" />
                Find a field officer
              </Link>
            )}
            <Link href="/products" className={ACTION}>
              <ShoppingBag className="size-4" aria-hidden="true" />
              Keep browsing
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

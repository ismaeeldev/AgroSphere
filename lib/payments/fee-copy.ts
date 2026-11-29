// Single source of truth for the Stripe fee pass-through wording (dashboard, billing, onboarding, marketing, tests).
// Plain language on purpose (low-literacy friendly). The fee is STRIPE's; AgroSphere adds nothing and earns nothing from it.
import { FEE_EXAMPLE } from "@/lib/payments/stripe-fee";

export const STRIPE_PRICING_URL = "https://stripe.com/pricing";

export const FEE_COPY = {
  label: "Stripe processing fee",
  shortBadge: "Stripe fee",
  popoverTitle: "About the Stripe fee",
  /** Exact wording requested by the product owner. */
  popover:
    "Stripe's fee: about 2.9% + 30c per card payment (about 3.20 USD on 100 USD). This is Stripe's charge, not an AgroSphere platform fee. AgroSphere takes no commission on your sales; your only cost to us is your monthly plan.",
  noCommission: "AgroSphere takes no commission on your sales. Your only cost to us is your monthly plan.",
  refundRule: "If you refund an order, Stripe keeps its fee. That fee stays with you.",
  howTitle: "How payments work",
  howSteps: [
    "Your customer pays by card through Stripe.",
    "Stripe takes its processing fee: about 2.9% + 30c. It is charged on the full amount, including tax.",
    "The rest goes to your Stripe account. AgroSphere adds no fee.",
  ],
  exampleLine: `Example: a ${FEE_EXAMPLE.currency} 100 sale. Stripe fee ${(FEE_EXAMPLE.feeMinor / 100).toFixed(2)}. You receive ${(FEE_EXAMPLE.netMinor / 100).toFixed(2)}.`,
  pricingLinkText: "See Stripe's pricing",
  faqQuestion: "Do you take a commission on my sales?",
  faqAnswer:
    "No. Stripe charges its standard card processing fee (about 2.9% + 30c) which we pass through at cost; AgroSphere never marks it up. You only pay your monthly plan.",
  pricingNote:
    "No commission on your sales. Stripe's card processing fee (about 2.9% + 30c) is passed through at cost, with no mark-up. You only pay your monthly plan.",
  notice: {
    title: "Payment fees have changed",
    body: "AgroSphere no longer takes a percentage of your sales. Stripe's own card fee (about 2.9% + 30c) is shown on each order and on your Finance page, at cost. You only pay your monthly plan.",
    dismiss: "Got it",
  },
  connectChecklist: "Connect payments. Stripe charges about 2.9% + 30c per card sale. AgroSphere adds no fee.",
} as const;

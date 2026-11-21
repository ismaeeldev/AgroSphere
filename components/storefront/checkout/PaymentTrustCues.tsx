import { Lock, ShieldCheck, Undo2 } from "lucide-react";
import type { SupportContact } from "@/lib/checkout/readiness";

// SF2: payment trust cues under Pay Now. Text only (no card-brand logos: no new image hosts, nothing to license).
// Copy is farmer-facing: it never mentions fees or platform internals. Returns and refunds are the store's own
// policy (the store is the seller), so the cue points at the store's contact details and the Terms.

export function PaymentTrustCues({ storeName, support, legalBaseUrl, hasReturnsPolicy = false }: { storeName: string; support: SupportContact; legalBaseUrl?: string; hasReturnsPolicy?: boolean }) {
  return (
    <ul className="flex flex-col gap-2 rounded-xl bg-muted/50 px-4 py-3 text-xs text-muted-foreground" aria-label="Payment security">
      <li className="flex items-start gap-2">
        <Lock className="mt-0.5 size-3.5 shrink-0 text-primary-ink" aria-hidden="true" />
        <span>
          <strong className="font-semibold text-foreground">Secure payment.</strong> You pay on Stripe&apos;s encrypted page. We never see or store your card details.
        </span>
      </li>
      <li className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary-ink" aria-hidden="true" />
        <span>Visa, Mastercard, American Express and other major cards accepted.</span>
      </li>
      <li className="flex items-start gap-2">
        <Undo2 className="mt-0.5 size-3.5 shrink-0 text-primary-ink" aria-hidden="true" />
        <span>
          Returns and refunds are handled by {storeName}
          {support.phone || support.email ? ` (${[support.phone, support.email].filter(Boolean).join(" · ")})` : ""}. See the{" "}
          <a href={hasReturnsPolicy ? "/returns" : `${legalBaseUrl ?? ""}/terms`} className="font-medium text-foreground underline underline-offset-4">
            {hasReturnsPolicy ? "returns policy" : "Terms"}
          </a>
          .
        </span>
      </li>
    </ul>
  );
}

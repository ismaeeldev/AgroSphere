import { Badge } from "@/components/ui/badge";
import { StripeFeeInfo } from "@/components/dashboard/payments/StripeFeeInfo";
import { formatMinor, formatMoney, toMinor } from "@/lib/orders/money";
import { FEE_COPY } from "@/lib/payments/fee-copy";

/**
 * Payment breakdown for one order paid through Stripe: customer paid, tax inside it, Stripe's processing fee
 * (at cost, never an AgroSphere fee) and what the company receives. `feeFinal` = the fee was reconciled to Stripe's
 * actual figure; until then it is an estimate.
 */
export function PaymentBreakdown({
  total,
  tax,
  stripeFee,
  feeFinal,
  refundedAmount,
  currency,
}: {
  total: number;
  tax: number;
  stripeFee: number;
  feeFinal: boolean;
  refundedAmount: number;
  currency: string;
}) {
  const netMinor = toMinor(total, currency) - toMinor(stripeFee, currency);
  return (
    <section aria-labelledby="payment-breakdown-title" className="rounded-xl border border-border/80 bg-card shadow-xs">
      <h2 id="payment-breakdown-title" className="border-b border-border/80 px-4 py-3 text-sm font-semibold tracking-tight text-foreground">
        Payment breakdown
      </h2>
      <dl className="flex flex-col gap-1.5 px-4 py-3.5 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Customer paid</dt>
          <dd className="font-mono tabular-nums text-foreground">{formatMoney(total, currency)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Tax (included above)</dt>
          <dd className="font-mono tabular-nums text-foreground">{formatMoney(tax, currency)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
            {FEE_COPY.label}
            <Badge variant="outline" className="text-xs font-normal">
              {FEE_COPY.shortBadge}
            </Badge>
            <StripeFeeInfo />
          </dt>
          <dd className="font-mono tabular-nums text-muted-foreground">-{formatMoney(stripeFee, currency)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-border/80 pt-2.5 font-semibold">
          <dt className="text-foreground">Net to you</dt>
          <dd className="font-mono tabular-nums text-foreground">{formatMinor(netMinor, currency)}</dd>
        </div>
      </dl>
      <p className="border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
        {feeFinal ? "Stripe's final fee for this payment." : "Estimated fee. It is updated to Stripe's final amount after the payment settles."} This is Stripe&apos;s charge, not an AgroSphere fee.
        {refundedAmount > 0 ? ` ${FEE_COPY.refundRule}` : ""}
      </p>
    </section>
  );
}

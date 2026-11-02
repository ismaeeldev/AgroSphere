import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/discounts/shared";
import { formatOrderNumber } from "@/lib/orders/transitions";
import type { PayoutRow } from "@/lib/finance/queries";

const dateFormatter = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

// Module 6.6 — Standard+ Payout Reconciliation (payout date, amount, linked orders). Data comes from
// lib/finance/queries.ts's getPayouts, a Module 8 seam that returns [] until Stripe Connect payout
// data exists — so today this always renders the empty state.
export function PayoutReconciliation({ payouts }: { payouts: PayoutRow[] }) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby="payouts-title">
      <div>
        <h2 id="payouts-title" className="text-base font-semibold">
          Payout reconciliation
        </h2>
        <p className="text-sm text-muted-foreground">Each Stripe payout to your bank, with the orders it covers.</p>
      </div>
      {payouts.length === 0 ? (
        // Plain block, not a colSpan table cell: a nowrap cell inside a horizontally-scrolling
        // table clipped this sentence at 390px.
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          No payouts yet — they&apos;ll be listed here once Stripe starts paying out your sales.
        </p>
      ) : (
        <>
          {/* < sm: stacked cards; the linked-order list wraps instead of forcing a sideways scroll. */}
          <ul className="flex flex-col gap-2 sm:hidden">
            {payouts.map((p) => (
              <li key={p.payoutId} className="rounded-lg border bg-card p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm">{dateFormatter.format(new Date(p.arrivalDate))}</span>
                  <span className="font-mono text-sm tabular-nums">{formatMoney(p.amount, p.currency)}</span>
                </div>
                <p className="mt-1 break-words font-mono text-xs text-muted-foreground">
                  {p.linkedOrderIds.length === 0 ? "No linked orders" : p.linkedOrderIds.map(formatOrderNumber).join(", ")}
                </p>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-lg border bg-card sm:block">
            <Table>
              <TableHeader>
                <TableRow className="h-10 bg-muted/50 hover:bg-muted/50">
                  <TableHead className="px-4 text-xs uppercase tracking-wide">Payout date</TableHead>
                  <TableHead className="px-4 text-right text-xs uppercase tracking-wide">Amount</TableHead>
                  <TableHead className="px-4 text-xs uppercase tracking-wide">Linked orders</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payouts.map((p) => (
                  <TableRow key={p.payoutId} className="h-12">
                    <TableCell className="whitespace-nowrap px-4">{dateFormatter.format(new Date(p.arrivalDate))}</TableCell>
                    <TableCell className="px-4 text-right font-mono text-sm tabular-nums">{formatMoney(p.amount, p.currency)}</TableCell>
                    <TableCell className="whitespace-normal px-4 font-mono text-xs text-muted-foreground">
                      {p.linkedOrderIds.length === 0 ? "—" : p.linkedOrderIds.map(formatOrderNumber).join(", ")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  );
}
